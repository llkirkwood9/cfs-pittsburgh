import { File, Paths } from "expo-file-system";
import * as IntentLauncher from "expo-intent-launcher";
import { useEffect, useSyncExternalStore } from "react";
import { AppState, Linking, Platform } from "react-native";
import { APP_VERSION } from "./Version";

/**
 * Whether a newer release of the app is out, and getting it. Each release is a GitHub release
 * tagged app-v<YYYY.MM.N> with the Android APK attached, and the same version goes to TestFlight
 * (see .github/workflows/app-release.yml). The app looks when it starts and when it comes back
 * to the front, at most every few hours.
 *
 * On Android the APK is downloaded inside the app and handed to Android's installer, so updating
 * is one tap here and Install there (the first time, Android also asks to allow installs from
 * this app). On iOS the update is installed from TestFlight, which this opens.
 */

/** The public releases of the repository the app is built from. */
const RELEASES_URL = "https://api.github.com/repos/llkirkwood9/cfs-pittsburgh/releases?per_page=15";

/** The release page, when downloading in the app doesn't work. */
const RELEASES_PAGE = "https://github.com/llkirkwood9/cfs-pittsburgh/releases/latest";

/** The app in TestFlight (its App Store Connect id, from eas.json). */
const TESTFLIGHT_APP = "beta.itunes.apple.com/v1/app/6822521083";

/** How often to look again while the app stays open or keeps coming back to the front. */
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

/**
 * The iOS build is processed by Apple after the release is published, so iPhones and iPads are
 * told about it only once it has had time to reach TestFlight.
 */
const IOS_DELAY_MS = 60 * 60 * 1000;

const APK_TYPE = "application/vnd.android.package-archive";

/** Intent.FLAG_GRANT_READ_URI_PERMISSION, so the installer can read the downloaded file. */
const FLAG_GRANT_READ_URI_PERMISSION = 1;

export type AppRelease = {
    version: string;
    /** The release's page on GitHub. */
    pageUrl: string;
    /** The APK to download; null when the release has none. */
    apkUrl: string | null;
    apkBytes: number | null;
};

export type AppUpdateState = {
    /** A release newer than this app, or nothing. */
    available: AppRelease | null;
    /** The version whose notice was put off with Later; the More page still offers it. */
    dismissed: string | null;
    /** The Android download: idle, how far it has got, or what went wrong. */
    phase: "idle" | "downloading" | "installing" | "failed";
    /** 0 to 1 while downloading, or null when the size isn't known. */
    progress: number | null;
    error: string | null;
};

let state: AppUpdateState = {
    available: null,
    dismissed: null,
    phase: "idle",
    progress: null,
    error: null,
};
const listeners = new Set<() => void>();
let lastCheck = 0;
let checking = false;

const set = (changes: Partial<AppUpdateState>) => {
    state = { ...state, ...changes };
    listeners.forEach((listener) => listener());
};

/**
 * A version's parts as numbers, e.g. "2026.11.2" -> [2026, 11, 2], or nothing when it isn't one.
 * @param version The version.
 * @returns The parts, or null.
 */
const parts = (version: string): number[] | null => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
    return match ? match.slice(1).map(Number) : null;
};

/**
 * Whether one version is newer than another.
 * @param candidate The release's version.
 * @param current This app's version.
 * @returns True when candidate is newer.
 */
export const IsNewer = (candidate: string, current: string): boolean => {
    const a = parts(candidate);
    const b = parts(current);
    if (!a || !b) return false;
    for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
};

/**
 * Whether this build takes part: a release build. Development builds, Expo Go and the browser test
 * build are numbered build 0 of the month (see app.config.js) and are never told to update.
 */
const IsReleaseBuild = (): boolean => {
    if (__DEV__ || Platform.OS === "web") return false;
    const current = parts(APP_VERSION);
    return current !== null && current[2] > 0;
};

type GitHubRelease = {
    tag_name?: string;
    html_url?: string;
    draft?: boolean;
    prerelease?: boolean;
    published_at?: string;
    assets?: { name?: string; browser_download_url?: string; size?: number }[];
};

/**
 * Looks for a newer release, unless it looked recently.
 * @param force Look even if it looked recently.
 */
export const CheckForUpdate = async (force = false): Promise<void> => {
    if (!IsReleaseBuild() || checking) return;
    if (!force && Date.now() - lastCheck < CHECK_EVERY_MS) return;

    checking = true;
    try {
        const response = await fetch(RELEASES_URL, {
            headers: { Accept: "application/vnd.github+json" },
        });
        if (!response.ok) return;
        lastCheck = Date.now();

        const releases = (await response.json()) as GitHubRelease[];
        const newest = releases
            .filter((r) => !r.draft && !r.prerelease && r.tag_name?.startsWith("app-v"))
            .map((r) => ({ release: r, version: r.tag_name!.slice("app-v".length) }))
            .filter((r) => parts(r.version) !== null)
            .sort((x, y) =>
                IsNewer(x.version, y.version) ? -1 : IsNewer(y.version, x.version) ? 1 : 0
            )[0];

        if (!newest || !IsNewer(newest.version, APP_VERSION)) {
            set({ available: null });
            return;
        }

        if (Platform.OS === "ios") {
            const published = Date.parse(newest.release.published_at ?? "");
            if (Number.isFinite(published) && Date.now() - published < IOS_DELAY_MS) return;
        }

        const apk = newest.release.assets?.find((a) => a.name?.toLowerCase().endsWith(".apk"));
        if (state.available?.version !== newest.version)
            set({
                available: {
                    version: newest.version,
                    pageUrl: newest.release.html_url ?? RELEASES_PAGE,
                    apkUrl: apk?.browser_download_url ?? null,
                    apkBytes: apk?.size ?? null,
                },
            });
    } catch {
        // No connection to GitHub - the cart's Wi-Fi, usually. It looks again later.
    } finally {
        checking = false;
    }
};

/** Puts the notice off until the next release; the More page still offers this one. */
export const DismissUpdate = () => {
    if (state.phase === "downloading") return;
    set({ dismissed: state.available?.version ?? null, phase: "idle", error: null });
};

/** Shows the notice again after Later, from the More page. */
export const ShowUpdate = () => set({ dismissed: null });

/** Opens the release's page on GitHub, to download the APK in the browser instead. */
export const OpenReleasePage = () =>
    Linking.openURL(state.available?.pageUrl ?? RELEASES_PAGE).catch(() => undefined);

/**
 * Gets the update: on Android, downloads the APK and opens Android's installer for it; on iOS,
 * opens the app in TestFlight.
 */
export const InstallUpdate = async (): Promise<void> => {
    const release = state.available;
    if (!release) return;

    if (Platform.OS === "ios") {
        try {
            await Linking.openURL(`itms-beta://${TESTFLIGHT_APP}`);
        } catch {
            await Linking.openURL(`https://${TESTFLIGHT_APP}`).catch(() => undefined);
        }
        return;
    }

    if (Platform.OS !== "android" || state.phase === "downloading") return;
    if (!release.apkUrl) {
        await OpenReleasePage();
        return;
    }

    set({ phase: "downloading", progress: 0, error: null });
    try {
        // One APK kept at a time; any earlier one is replaced.
        const file = new File(Paths.cache, "cfs-sales-update.apk");
        if (file.exists) file.delete();

        const downloaded = await File.downloadFileAsync(release.apkUrl, file, {
            idempotent: true,
            onProgress: ({ bytesWritten, totalBytes }) => {
                const total = totalBytes > 0 ? totalBytes : (release.apkBytes ?? 0);
                set({ progress: total > 0 ? Math.min(1, bytesWritten / total) : null });
            },
        });

        set({ phase: "installing", progress: 1 });
        await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
            data: downloaded.contentUri,
            type: APK_TYPE,
            flags: FLAG_GRANT_READ_URI_PERMISSION,
        });
        // Back here: the installer was closed without installing (installing restarts the app).
        set({ phase: "idle", progress: null });
    } catch (e) {
        set({
            phase: "failed",
            progress: null,
            error: e instanceof Error && e.message ? e.message : "The download didn't finish.",
        });
    }
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

/**
 * The update state, kept current.
 * @returns The state.
 */
export const useAppUpdate = (): AppUpdateState => useSyncExternalStore(subscribe, () => state);

/**
 * Looks for an update now and whenever the app comes back to the front. Used once, in the shell.
 */
export const useUpdateChecks = () => {
    useEffect(() => {
        void CheckForUpdate();
        const subscription = AppState.addEventListener("change", (next) => {
            if (next === "active") void CheckForUpdate();
        });
        return () => subscription.remove();
    }, []);
};
