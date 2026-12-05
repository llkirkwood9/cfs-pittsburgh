import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Icon from "../Components/Elements/Icon";
import Page from "../Components/Elements/Page";
import SizeGuideModal from "../Components/Elements/SizeGuideModal";
import Text from "../Components/Elements/Text";
import ChangePasswordModal from "../Components/Navbar/ChangePasswordModal";
import { useAuth } from "@shared/Context/AuthContext";
import { HasRole, Initials, UserRoleLabels } from "@shared/Models/User";
import { useTheme } from "../Hooks/UseTheme";
import { ThemeChoices } from "@shared/Lib/Themes";
import { cx } from "../Lib/ClassNames";
import { ScreenLinks } from "../Lib/ScreenLinks";
import {
    CanCheckForUpdate,
    CanUpdateInApp,
    CheckForUpdateNow,
    ShowUpdate,
    TestUpdate,
    useAppUpdate,
} from "../Lib/AppUpdate";
import { APP_VERSION } from "../Lib/Version";
import { CanOpen, MenuIcons, MenuScreens, Screens } from "@shared/Lib/Screens";

/** The dashboard's menu past the four tabs on the bar, in the same order. */
const items = MenuScreens.filter((screen) => ScreenLinks[screen].inMore).map((screen) => ({
    screen,
    href: ScreenLinks[screen].href,
    icon: MenuIcons[screen],
    label: Screens[screen].title,
}));

/** One row of a grouped list, iOS Settings style. */
const Row = ({
    icon,
    label,
    onPress,
    danger = false,
    last = false,
}: {
    icon: string;
    label: string;
    onPress: () => void;
    danger?: boolean;
    last?: boolean;
}) => (
    <Pressable
        onPress={onPress}
        accessibilityRole="button"
        className={cx(
            "min-h-[52px] flex-row items-center gap-3 px-4 active:bg-zinc-100 dark:active:bg-zinc-700",
            !last && "border-b border-zinc-100 dark:border-zinc-700"
        )}
    >
        <View
            className={cx(
                "h-8 w-8 items-center justify-center rounded-lg",
                danger ? "bg-red-600" : "bg-sky-700 dark:bg-sky-600"
            )}
        >
            <Icon icon={icon} className="text-sm text-white" />
        </View>
        <Text
            className={cx(
                "flex-1 text-base font-medium",
                danger ? "text-red-700 dark:text-red-400" : "text-zinc-900 dark:text-zinc-100"
            )}
        >
            {label}
        </Text>
        {!danger && <Icon icon="fa-solid fa-chevron-right" className="text-xs text-zinc-400" />}
    </Pressable>
);

/** A titled group of rows. */
const Group = ({ title, children }: { title?: string; children: React.ReactNode }) => (
    <View className="gap-2">
        {title && (
            <Text className="px-4 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                {title}
            </Text>
        )}
        <View className="overflow-hidden rounded-xl bg-white raised-sm dark:bg-zinc-800">
            {children}
        </View>
    </View>
);

/**
 * The More tab: the screens that don't fit on the tab bar, for the roles that use them, and the
 * things the dashboard keeps in its menu bar - the size chart, the theme, the signed-in crew
 * member, their password and signing out.
 */
const MorePage = () => {
    const { user, logout } = useAuth();
    const { theme, setTheme } = useTheme();
    const [showSizes, setShowSizes] = useState<boolean>(false);
    const [changingPassword, setChangingPassword] = useState<boolean>(false);
    const update = useAppUpdate();
    const isSystemAdmin = HasRole(user?.role, "SystemAdmin");
    const checkLabel =
        update.check === "checking"
            ? "Checking for updates..."
            : update.check === "current"
              ? "Up to date - check again"
              : "Check for updates";

    const visible = items.filter((item) => CanOpen(item.screen, user?.role));

    const signOut = async () => {
        await logout();
        router.replace("/login");
    };

    return (
        <Page navbar>
            <View className="mx-auto w-full max-w-2xl gap-6">
                <View className="flex-row items-center gap-3 px-1">
                    <View className="h-12 w-12 items-center justify-center rounded-full bg-sky-600">
                        <Text className="text-lg font-bold text-white">{Initials(user?.name)}</Text>
                    </View>
                    <View className="flex-1">
                        <Text className="text-lg font-bold">{user?.name}</Text>
                        <Text className="text-sm text-zinc-500 dark:text-zinc-400">
                            {user?.role ? UserRoleLabels[user.role] : ""}
                            {user?.territoryNames?.length
                                ? ` · ${user.territoryNames.join(", ")}`
                                : user?.territoryName
                                  ? ` · ${user.territoryName}`
                                  : ""}
                        </Text>
                    </View>
                </View>

                {visible.length > 0 && (
                    <Group>
                        {visible.map((item, index) => (
                            <Row
                                key={item.label}
                                icon={item.icon}
                                label={item.label}
                                onPress={() => router.push(item.href)}
                                last={index === visible.length - 1}
                            />
                        ))}
                    </Group>
                )}

                <Group>
                    <Row
                        icon="fa-solid fa-ruler-combined"
                        label="Mattress sizes"
                        onPress={() => setShowSizes(true)}
                        last
                    />
                </Group>

                <Group title="Theme">
                    <View className="flex-row gap-2 p-3">
                        {ThemeChoices.map((option) => {
                            const active = theme === option.value;
                            const color = active
                                ? "text-white"
                                : "text-zinc-700 dark:text-zinc-200";
                            return (
                                <Pressable
                                    key={option.value}
                                    onPress={() => setTheme(option.value)}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: active }}
                                    className={cx(
                                        "min-h-[48px] flex-1 flex-row items-center justify-center gap-2 rounded-xl",
                                        active
                                            ? "bg-sky-700 dark:bg-sky-600"
                                            : "bg-zinc-100 dark:bg-zinc-700"
                                    )}
                                >
                                    <Icon icon={option.icon} className={cx("text-sm", color)} />
                                    <Text className={cx("text-sm font-semibold", color)}>
                                        {option.label}
                                    </Text>
                                </Pressable>
                            );
                        })}
                    </View>
                </Group>

                {CanUpdateInApp &&
                    ((update.available && !update.available.test) ||
                        CanCheckForUpdate() ||
                        isSystemAdmin) && (
                        <Group title="App updates">
                            {update.available && !update.available.test ? (
                                <Row
                                    icon="fa-solid fa-circle-arrow-up"
                                    label={`Update available - version ${update.available.version}`}
                                    onPress={ShowUpdate}
                                    last={!isSystemAdmin}
                                />
                            ) : (
                                CanCheckForUpdate() && (
                                    <Row
                                        icon="fa-solid fa-rotate"
                                        label={checkLabel}
                                        onPress={() => void CheckForUpdateNow()}
                                        last={!isSystemAdmin}
                                    />
                                )
                            )}
                            {isSystemAdmin && (
                                <Row
                                    icon="fa-solid fa-flask"
                                    label="Test the update"
                                    onPress={() => void TestUpdate()}
                                    last
                                />
                            )}
                        </Group>
                    )}
                {CanUpdateInApp && update.check === "offline" && (
                    <Text className="-mt-4 px-4 text-xs text-red-700 dark:text-red-400">
                        Couldn&apos;t reach GitHub. Check the connection and try again.
                    </Text>
                )}

                <Group title="Account">
                    <Row
                        icon="fa-solid fa-key"
                        label="Change password"
                        onPress={() => setChangingPassword(true)}
                    />
                    <Row
                        icon="fa-solid fa-right-from-bracket"
                        label="Sign out"
                        onPress={signOut}
                        danger
                        last
                    />
                </Group>

                <Text className="px-4 text-center text-xs text-zinc-500 dark:text-zinc-400">
                    Version {APP_VERSION}
                </Text>
            </View>

            {showSizes && <SizeGuideModal onClose={() => setShowSizes(false)} />}
            {changingPassword && <ChangePasswordModal onClose={() => setChangingPassword(false)} />}
        </Page>
    );
};

export default MorePage;
