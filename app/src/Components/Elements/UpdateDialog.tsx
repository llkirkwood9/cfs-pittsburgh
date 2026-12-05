import { Platform, View } from "react-native";
import Button from "./Button";
import Icon from "./Icon";
import Modal from "./Modal";
import Text from "./Text";
import {
    DismissUpdate,
    InstallUpdate,
    OpenReleasePage,
    useAppUpdate,
    useUpdateChecks,
} from "../../Lib/AppUpdate";
import { APP_VERSION } from "../../Lib/Version";

/**
 * Tells the crew a newer version of the app is out, once per release, and gets it: on Android it
 * downloads and opens the installer right here; on iOS it opens TestFlight. Later puts it off
 * until the next release - the More page still offers this one.
 */
const UpdateDialog = () => {
    useUpdateChecks();
    const { available, dismissed, phase, progress, error } = useAppUpdate();

    if (!available || dismissed === available.version) return null;

    const android = Platform.OS === "android";
    const busy = phase === "downloading" || phase === "installing";
    const percent = progress === null ? null : Math.round(progress * 100);
    const size = available.apkBytes ? ` (${Math.round(available.apkBytes / 1024 / 1024)} MB)` : "";

    return (
        <Modal
            title={available.test ? "Test the update" : "Update available"}
            onClose={DismissUpdate}
            dismissible={!busy}
            footer={
                <>
                    <Button
                        text="Later"
                        onClick={DismissUpdate}
                        disabled={busy}
                        className="bg-zinc-500 dark:bg-zinc-600"
                    />
                    <Button
                        text={
                            phase === "downloading"
                                ? `Downloading${percent === null ? "..." : ` ${percent}%`}`
                                : phase === "failed"
                                  ? "Try again"
                                  : android
                                    ? "Update now"
                                    : "Open TestFlight"
                        }
                        icon={
                            android
                                ? "fa-solid fa-download"
                                : "fa-solid fa-arrow-up-right-from-square"
                        }
                        onClick={() => void InstallUpdate()}
                        loading={busy}
                    />
                </>
            }
        >
            <View className="gap-3">
                <View className="flex-row items-center gap-3">
                    <Icon
                        icon="fa-solid fa-circle-arrow-up"
                        className="text-3xl text-sky-700 dark:text-sky-400"
                    />
                    <Text className="flex-1 text-base text-zinc-800 dark:text-zinc-100">
                        Version <Text className="font-bold">{available.version}</Text> is ready.
                        This device has {APP_VERSION}.
                    </Text>
                </View>

                {available.test && (
                    <Text className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                        This is a test, offering the newest release even though it isn&apos;t newer
                        than this device&apos;s. Installing the same version reinstalls it; Android
                        won&apos;t install an older one over a newer one.
                    </Text>
                )}

                {android ? (
                    <Text className="text-sm text-zinc-600 dark:text-zinc-400">
                        Tap Update now to download it{size}, then tap Install when Android asks. The
                        first time, Android may ask you to allow installs from CFS Sales - turn that
                        on, then go back. Your sign-in and settings are kept.
                    </Text>
                ) : (
                    <Text className="text-sm text-zinc-600 dark:text-zinc-400">
                        Open TestFlight and tap Update next to CFS Sales. Your sign-in and settings
                        are kept.
                    </Text>
                )}

                {phase === "downloading" && (
                    <View className="h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-700">
                        <View
                            className="h-full rounded-full bg-sky-700 dark:bg-sky-500"
                            style={{ width: `${percent ?? 10}%` }}
                        />
                    </View>
                )}

                {phase === "installing" && (
                    <Text className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                        Opening the installer...
                    </Text>
                )}

                {phase === "failed" && (
                    <View className="gap-2 rounded-xl bg-red-50 p-3 dark:bg-red-950">
                        <Text className="text-sm text-red-800 dark:text-red-200">
                            The update didn&apos;t download: {error}
                        </Text>
                        <Button
                            text="Download from GitHub instead"
                            icon="fa-solid fa-arrow-up-right-from-square"
                            onClick={() => void OpenReleasePage()}
                            className="bg-zinc-500 dark:bg-zinc-600"
                        />
                    </View>
                )}
            </View>
        </Modal>
    );
};

export default UpdateDialog;
