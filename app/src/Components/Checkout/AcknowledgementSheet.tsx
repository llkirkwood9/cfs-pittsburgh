import type { ReactNode } from "react";
import { TextInput, View } from "react-native";
// The gesture handler's scroll view, so a stroke on the signature pad wins over scrolling.
import { ScrollView } from "react-native-gesture-handler";
import Button from "../Elements/Button";
import FullScreenSheet from "../Elements/FullScreenSheet";
import Icon from "../Elements/Icon";
import SignaturePad from "../Elements/SignaturePad";
import Text from "../Elements/Text";
import { RenderTermText } from "../Elements/TermText";
import { useSettingsFor } from "@shared/Context/SettingsContext";
import { useBreakpoint } from "../../Hooks/UseBreakpoint";
import { cx } from "../../Lib/ClassNames";
import { useCheckoutAcknowledgements } from "@shared/Hooks/useCheckoutForms";
import { DetailsSummaryOf } from "@shared/Lib/Checkout";
import { MattressesWithoutWarranty, NoWarrantySignatureText } from "@shared/Lib/Orders";
import { TermFor } from "@shared/Models/GeneralSettings";
import type { Order } from "@shared/Models/Order";
import { Limits } from "@shared/Lib/Limits";

type Props = {
    order: Order;
    onSave: (changes: Order) => Promise<void>;
    onClose: () => void;
};

/**
 * Everything the customer is confirming on the first step: who they are, how to reach them, where
 * the order goes and how each item is getting there.
 */
const DetailsSummary = ({ order }: { order: Order }) => {
    const { sm } = useBreakpoint();
    const { billing, delivery, phones, items } = DetailsSummaryOf(order);

    const missing = (
        <Text className="text-lg italic text-amber-700 dark:text-amber-400">Not given</Text>
    );
    const value = (text: ReactNode) =>
        typeof text === "string" ? <Text className="text-lg">{text}</Text> : text;

    const rows: [string, ReactNode][] = [
        ["Name", order.billingName ? value(order.billingName) : missing],
        [
            "Address",
            billing.length
                ? billing.map((l) => (
                      <Text key={l} className="text-lg">
                          {l}
                      </Text>
                  ))
                : missing,
        ],
        ["Phone", phones ? value(phones) : missing],
        ["Email", order.billingEmail ? value(order.billingEmail) : missing],
        [
            "Deliver to",
            delivery === null ? (
                value("Same as the address above")
            ) : (
                <>
                    {order.deliveryName ? (
                        <Text className="text-lg">{order.deliveryName}</Text>
                    ) : null}
                    {delivery.length
                        ? delivery.map((l) => (
                              <Text key={l} className="text-lg">
                                  {l}
                              </Text>
                          ))
                        : missing}
                    {order.deliveryCell ? (
                        <Text className="text-lg">{order.deliveryCell}</Text>
                    ) : null}
                </>
            ),
        ],
    ];
    if (items.length > 0)
        rows.push([
            "How it arrives",
            items.map((item) => (
                <Text key={item.id} className="text-lg">
                    {item.name}{" "}
                    <Text className="text-lg text-zinc-500 dark:text-zinc-400">- {item.how}</Text>
                </Text>
            )),
        ]);

    return (
        <View className="mt-6 rounded-2xl border-2 border-zinc-200 bg-white px-5 dark:border-zinc-700 dark:bg-zinc-800">
            {rows.map(([label, content], index) => (
                <View
                    key={label}
                    className={cx(
                        "gap-1 py-3",
                        sm && "flex-row gap-4",
                        index > 0 && "border-t border-zinc-200 dark:border-zinc-700"
                    )}
                >
                    <Text
                        className={cx(
                            "text-sm font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400",
                            sm && "w-40 pt-1"
                        )}
                    >
                        {label}
                    </Text>
                    <View className="flex-1">{content}</View>
                </View>
            ))}
        </View>
    );
};

/**
 * The tablet is turned around for this. The customer reads each point, initials it, then signs
 * once at the end. Progress is explicit so nobody is initialling something they have not seen,
 * and everything is written back in a single save. Full screen, so it can't be swiped away.
 */
const AcknowledgementSheet = ({ order, onSave, onClose }: Props) => {
    // The same wording the sales sheet prints beside each set of initials, set under Settings.
    // The wording of the territory the sale is being taken in.
    const settings = useSettingsFor(order.territoryId);

    const {
        step,
        totalSteps,
        isSignatureStep,
        current,
        currentInitials,
        setCurrentInitials,
        signature,
        setSignature,
        printedName,
        setPrintedName,
        saving,
        next,
        back,
        finish,
    } = useCheckoutAcknowledgements(order, onSave, onClose);
    const term = TermFor(settings.terms, current.term);
    const noWarranty = MattressesWithoutWarranty(order);

    return (
        <FullScreenSheet
            onClose={onClose}
            header={
                <View className="mx-auto w-full max-w-3xl px-5 py-4">
                    <View className="flex-row items-center gap-3">
                        <Icon icon="fa-solid fa-file-signature" className="text-2xl text-white" />
                        <View>
                            <Text className="text-xl font-bold text-white">
                                A few things to confirm
                            </Text>
                            <Text className="text-sm text-sky-100">
                                Step {step + 1} of {totalSteps}
                            </Text>
                        </View>
                    </View>

                    <View className="mt-3 flex-row gap-1.5">
                        {Array.from({ length: totalSteps }).map((_, index) => (
                            <View
                                key={index}
                                className={cx(
                                    "h-1.5 flex-1 rounded-full",
                                    index <= step ? "bg-white" : "bg-white/30"
                                )}
                            />
                        ))}
                    </View>
                </View>
            }
            footer={
                <View className="mx-auto w-full max-w-3xl flex-row gap-3 px-4 py-4">
                    <Button
                        text={step === 0 ? "Cancel" : "Back"}
                        icon={step === 0 ? undefined : "fa-solid fa-arrow-left"}
                        onClick={back}
                        className="min-h-[60px] bg-zinc-500 px-6 text-lg dark:bg-zinc-600"
                    />
                    {isSignatureStep ? (
                        <Button
                            text={noWarranty.length ? "I accept no warranty - Done" : "Done"}
                            icon="fa-solid fa-check"
                            onClick={finish}
                            loading={saving}
                            className="min-h-[60px] flex-1 bg-green-700 text-lg dark:bg-green-600"
                        />
                    ) : (
                        <Button
                            text={
                                current.key === "customerInfoInitials"
                                    ? "My details are correct"
                                    : "I understand"
                            }
                            icon="fa-solid fa-arrow-right"
                            onClick={next}
                            className="min-h-[60px] flex-1 text-lg"
                        />
                    )}
                </View>
            }
        >
            <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 24 }}
                keyboardShouldPersistTaps="handled"
            >
                <View className="mx-auto w-full max-w-3xl">
                    {!isSignatureStep ? (
                        <>
                            <Text className="text-2xl font-bold">{term.title}</Text>
                            <Text className="mt-4 text-base leading-relaxed text-zinc-700 dark:text-zinc-300">
                                {RenderTermText(term.text)}
                            </Text>
                            {current.key === "customerInfoInitials" && (
                                <Text className="mt-2 text-sm text-zinc-500 dark:text-zinc-400">
                                    If anything below is wrong, tap Cancel and let us know before
                                    you initial.
                                </Text>
                            )}

                            {current.key === "customerInfoInitials" && (
                                <DetailsSummary order={order} />
                            )}

                            <View className="mt-8">
                                <Text className="text-base font-semibold text-zinc-800 dark:text-zinc-100">
                                    Your initials
                                </Text>
                                <TextInput
                                    key={current.key}
                                    value={currentInitials}
                                    onChangeText={setCurrentInitials}
                                    maxLength={Limits.initials}
                                    autoCapitalize="characters"
                                    autoCorrect={false}
                                    placeholder="AB"
                                    placeholderTextColor="#a1a1aa"
                                    accessibilityLabel="Your initials"
                                    className="mt-2 min-h-[72px] w-40 rounded-2xl border-2 border-zinc-300 bg-white text-center text-3xl font-bold tracking-widest text-zinc-900 focus:border-sky-600 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
                                />
                            </View>
                        </>
                    ) : (
                        <>
                            <Text className="text-2xl font-bold">Sign to finish</Text>
                            <Text className="mt-2 text-base text-zinc-600 dark:text-zinc-400">
                                Your signature confirms your details and the points you just
                                initialled.
                            </Text>

                            {noWarranty.length > 0 && (
                                <View
                                    accessibilityRole="alert"
                                    className="mt-6 rounded-2xl border-4 border-red-600 bg-red-50 p-5 dark:border-red-500 dark:bg-red-950"
                                >
                                    <View className="flex-row items-center gap-3">
                                        <Icon
                                            icon="fa-solid fa-triangle-exclamation"
                                            className="text-3xl text-red-700 dark:text-red-300"
                                        />
                                        <Text className="text-2xl font-extrabold uppercase tracking-wide text-red-700 dark:text-red-300">
                                            No warranty
                                        </Text>
                                    </View>
                                    <Text className="mt-3 text-lg font-semibold text-red-900 dark:text-red-100">
                                        {noWarranty.length === 1
                                            ? "This mattress does not come with a manufacturer warranty:"
                                            : "These mattresses do not come with a manufacturer warranty:"}
                                    </Text>
                                    {noWarranty.map((name, index) => (
                                        <Text
                                            key={index}
                                            className="mt-1 pl-2 text-lg text-red-900 dark:text-red-100"
                                        >
                                            {"• "}
                                            {name}
                                        </Text>
                                    ))}
                                    <Text className="mt-3 text-base font-bold text-red-800 dark:text-red-200">
                                        {NoWarrantySignatureText}
                                    </Text>
                                </View>
                            )}

                            <View className="mt-6">
                                <Text className="text-base font-semibold text-zinc-800 dark:text-zinc-100">
                                    Print your name
                                </Text>
                                <TextInput
                                    value={printedName}
                                    onChangeText={setPrintedName}
                                    maxLength={Limits.printedName}
                                    autoCapitalize="words"
                                    accessibilityLabel="Print your name"
                                    className="mt-2 min-h-[60px] w-full rounded-2xl border-2 border-zinc-300 bg-white px-4 text-lg text-zinc-900 focus:border-sky-600 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100"
                                />
                            </View>

                            <View className="mt-6">
                                <Text className="text-base font-semibold text-zinc-800 dark:text-zinc-100">
                                    Signature
                                </Text>
                                <View className="mt-2">
                                    <SignaturePad value={signature} onChange={setSignature} />
                                </View>
                            </View>
                        </>
                    )}
                </View>
            </ScrollView>
        </FullScreenSheet>
    );
};

export default AcknowledgementSheet;
