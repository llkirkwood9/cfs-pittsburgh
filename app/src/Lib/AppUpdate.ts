import { Directory, DownloadTask, File, Paths } from "expo-file-system";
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
    /**
     * Offered by a system admin's Test the update on the More page, whatever its version, to try
     * the download and installer without a newer release.
     */
    test?: boolean;
};

/** What the last Check for updates found, for the More page. */
export type UpdateCheckResult = "checking" | "available" | "current" | "offline" | null;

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
    /** What Check for updates on the More page found; null until it's used. */
    check: UpdateCheckResult;
};

let state: AppUpdateState = {
    available: null,
    dismissed: null,
    phase: "idle",
    progress: null,
    error: null,
    check: null,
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

type NewestRelease = { release: AppRelease; publishedAt: number };

/**
 * The newest published release on GitHub.
 * @returns The release, null when there is none, or undefined when GitHub couldn't be reached.
 */
const FetchNewestRelease = async (): Promise<NewestRelease | null | undefined> => {
    try {
        const response = await fetch(RELEASES_URL, {
            headers: { Accept: "application/vnd.github+json" },
        });
        if (!response.ok) return undefined;

        const releases = (await response.json()) as GitHubRelease[];
        const newest = releases
            .filter((r) => !r.draft && !r.prerelease && r.tag_name?.startsWith("app-v"))
            .map((r) => ({ release: r, version: r.tag_name!.slice("app-v".length) }))
            .filter((r) => parts(r.version) !== null)
            .sort((x, y) =>
                IsNewer(x.version, y.version) ? -1 : IsNewer(y.version, x.version) ? 1 : 0
            )[0];
        if (!newest) return null;

        const apk = newest.release.assets?.find((a) => a.name?.toLowerCase().endsWith(".apk"));
        return {
            release: {
                version: newest.version,
                pageUrl: newest.release.html_url ?? RELEASES_PAGE,
                apkUrl: apk?.browser_download_url ?? null,
                apkBytes: apk?.size ?? null,
            },
            publishedAt: Date.parse(newest.release.published_at ?? ""),
        };
    } catch {
        // No connection to GitHub - the cart's Wi-Fi, usually.
        return undefined;
    }
};

/**
 * Looks for a newer release, unless it looked recently.
 * @param force Look even if it looked recently.
 * @returns Whether a newer release is available, the app is current, or GitHub couldn't be
 * reached; null when it didn't look.
 */
export const CheckForUpdate = async (
    force = false
): Promise<Exclude<UpdateCheckResult, "checking"> | null> => {
    if (!IsReleaseBuild() || checking) return null;
    if (!force && Date.now() - lastCheck < CHECK_EVERY_MS) return null;

    checking = true;
    try {
        const newest = await FetchNewestRelease();
        if (newest === undefined) return "offline";
        lastCheck = Date.now();

        // A test offered by Test the update stays until it's put off or installed.
        if (state.available?.test) return "current";

        if (!newest || !IsNewer(newest.release.version, APP_VERSION)) {
            set({ available: null });
            return "current";
        }

        if (Platform.OS === "ios") {
            const published = newest.publishedAt;
            if (Number.isFinite(published) && Date.now() - published < IOS_DELAY_MS)
                return "current";
        }

        if (state.available?.version !== newest.release.version) set({ available: newest.release });
        return "available";
    } finally {
        checking = false;
    }
};

/**
 * Check for updates on the More page: looks now and opens the notice when there is one.
 */
export const CheckForUpdateNow = async (): Promise<void> => {
    if (state.check === "checking") return;
    set({ check: "checking" });
    const result = await CheckForUpdate(true);
    set({ check: result ?? "current" });
    if (result === "available") ShowUpdate();
};

/** Whether this build can be updated from inside the app at all (not the browser test build). */
export const CanUpdateInApp = Platform.OS === "android" || Platform.OS === "ios";

/** Whether Check for updates means anything on this build: a release build on a phone or tablet. */
export const CanCheckForUpdate = (): boolean => CanUpdateInApp && IsReleaseBuild();

/**
 * Test the update, for a system admin: offers the newest release whatever its version, so the
 * notice, the download and Android's installer can be tried without a newer release. Installing
 * the same version reinstalls it over itself, keeping sign-in and settings.
 */
export const TestUpdate = async (): Promise<void> => {
    if (state.check === "checking" || state.phase === "downloading") return;
    set({ check: "checking" });
    const newest = await FetchNewestRelease();
    if (!newest) {
        set({ check: "offline" });
        return;
    }
    set({
        check: null,
        available: { ...newest.release, test: true },
        dismissed: null,
        phase: "idle",
        progress: null,
        error: null,
    });
};

/** Puts the notice off until the next release; the More page still offers this one. */
export const DismissUpdate = () => {
    if (state.phase === "downloading") return;
    // A test is only ever offered on request, so putting it off ends it.
    if (state.available?.test) {
        set({ available: null, dismissed: null, phase: "idle", error: null });
        lastCheck = 0;
        void CheckForUpdate();
        return;
    }
    set({ dismissed: state.available?.version ?? null, phase: "idle", error: null });
};

/** Shows the notice again after Later, from the More page. */
export const ShowUpdate = () => set({ dismissed: null });

/** Opens the release's page on GitHub, to download the APK in the browser instead. */
export const OpenReleasePage = () =>
    Linking.openURL(state.available?.pageUrl ?? RELEASES_PAGE).catch(() => undefined);

/** How many times a dropped download picks up where it stopped before giving up. */
const DOWNLOAD_ATTEMPTS = 5;

/**
 * Downloads a release's APK into the cache. A download task is used rather than
 * File.downloadFileAsync, whose Android client gives up after 10 seconds without data - too short
 * for a 100 MB file on a cart's Wi-Fi. When the connection drops part way, it carries on from the
 * bytes it already has (a Range request), and Try again does the same.
 * @param url The APK's URL.
 * @param version The release's version, so a partial download of an older release isn't reused.
 * @param expectedBytes The APK's size from GitHub, or null when unknown.
 * @returns The downloaded file.
 */
const DownloadApk = async (
    url: string,
    version: string,
    expectedBytes: number | null
): Promise<File> => {
    // One APK kept at a time; any other release's is removed.
    const name = `cfs-sales-update-${version}.apk`;
    for (const entry of new Directory(Paths.cache).list())
        if (
            entry instanceof File &&
            entry.name.startsWith("cfs-sales-update") &&
            entry.name !== name
        )
            entry.delete();
    const file = new File(Paths.cache, name);

    const options = {
        onProgress: ({
            bytesWritten,
            totalBytes,
        }: {
            bytesWritten: number;
            totalBytes: number;
        }) => {
            const total = totalBytes > 0 ? totalBytes : (expectedBytes ?? 0);
            set({ progress: total > 0 ? Math.min(1, bytesWritten / total) : null });
        },
    };

    let lastError: unknown = null;
    for (let attempt = 0; attempt < DOWNLOAD_ATTEMPTS; attempt++) {
        const have = file.exists ? file.size : 0;
        if (expectedBytes && have === expectedBytes) return file;
        if (expectedBytes && have > expectedBytes) file.delete();

        const task =
            have > 0 && (!expectedBytes || have < expectedBytes)
                ? DownloadTask.fromSavable(
                      { url, fileUri: file.uri, isDirectory: false, resumeData: String(have) },
                      options
                  )
                : new DownloadTask(url, file, options);
        try {
            const downloaded =
                task.state === "paused" ? await task.resumeAsync() : await task.downloadAsync();
            if (!downloaded) throw new Error("The download stopped.");
            if (expectedBytes && downloaded.size !== expectedBytes) {
                // Not the whole file - carry on from what arrived, or start over if it's too big.
                lastError = new Error("The download didn't finish.");
                continue;
            }
            return downloaded;
        } catch (e) {
            lastError = e;
            // Give the connection a moment before picking up again.
            await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
        } finally {
            task.release();
        }
    }
    throw lastError instanceof Error ? lastError : new Error("The download didn't finish.");
};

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
        const downloaded = await DownloadApk(release.apkUrl, release.version, release.apkBytes);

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
