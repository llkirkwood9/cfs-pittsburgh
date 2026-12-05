import { Image } from "expo-image";
import { Fragment } from "react";
import type { Ref } from "react";
import { Text, View } from "react-native";
import { Blank, Cell, FieldLabel, Row, SheetText } from "./SheetTable";
import { RenderTermText } from "../Elements/TermText";
import { useSettingsFor } from "@shared/Context/SettingsContext";
import { FormatCurrency, FormatShortDate, FormatStampDate } from "@shared/Lib/Format";
import {
    IsMattressWithoutWarranty,
    NoWarrantyLineText,
    NoWarrantySignatureText,
    PrintedInitials,
} from "@shared/Lib/Orders";
import { ReceiptModel } from "@shared/Lib/Receipt";
import { ChoicesText, LineDiscountText, LineHasDiscount } from "@shared/Lib/Pricing";
import { SHEET_WIDTH } from "../../Lib/SheetPdf";

import type { SalesTermKey } from "@shared/Models/GeneralSettings";
import type { Order } from "@shared/Models/Order";

/**
 * Extra points on every item row beyond the shared row height, so iOS has room for each line's
 * full height and nothing is clipped. The sheet is scaled to fit the page when printed.
 */
const ROW_ROOM = 4;

type Props = {
    order: Order;
    /** The sheet itself, for capturing into a PDF. */
    sheetRef?: Ref<View>;
};

/** The item grid's columns, as on the paper form; the description takes what is left. */
const COLUMNS = {
    brand: "10%",
    size: "6%",
    qty: "5%",
    takeWith: "5%",
    unit: "11%",
    discount: "9%",
    sale: "11%",
    total: "12%",
} as const;

/**
 * A copy of the CFS sales sheet, laid out at paper width whatever the screen. Everything here is
 * black on white with hard borders because it is photocopied and filed, not read on a screen. A
 * sheet always fits one page: with more lines than the paper grid holds, the rows get shorter,
 * and past that the PDF scales the page down.
 */
const ReceiptSheet = ({ order, sheetRef }: Props) => {
    // The business details of the territory the sale was taken in.
    const settings = useSettingsFor(order.territoryId);
    const {
        term,
        lines,
        notice,
        blanks,
        rowPx,
        compact,
        rowFont,
        salesName,
        checkoutName,
        showCheckout,
        financing,
        paymentRows,
        noWarranty,
    } = ReceiptModel(order, settings.terms);

    const addressBlock = (side: "billing" | "delivery") => {
        const get = (key: string): string =>
            ((order as unknown as Record<string, string | null | undefined>)[side + key] ?? "") ||
            "";
        const field = (labelText: string, value: string, size = 10) => (
            <SheetText size={size}>
                <FieldLabel>{labelText}</FieldLabel>
                {value}
            </SheetText>
        );

        return (
            <View>
                <Row>
                    <Cell flex={1} height={26}>
                        {field("Name:", get("Name"), 11)}
                    </Cell>
                </Row>
                <Row>
                    <Cell flex={1} height={26}>
                        {field("Address:", get("Address"), 11)}
                    </Cell>
                </Row>
                <Row>
                    <Cell width="33.4%" height={24}>
                        {field("Unit #:", get("Unit"))}
                    </Cell>
                    <Cell width="33.3%" height={24}>
                        {field("Floor:", get("Floor"))}
                    </Cell>
                    <Cell flex={1} height={24}>
                        {field("Suite #:", get("Suite"))}
                    </Cell>
                </Row>
                <Row>
                    <Cell width="33.4%" height={24}>
                        {field("City:", get("City"))}
                    </Cell>
                    <Cell width="33.3%" height={24}>
                        {field("State:", get("State"))}
                    </Cell>
                    <Cell flex={1} height={24}>
                        {field("Zip:", get("Zip"))}
                    </Cell>
                </Row>
                <Row>
                    <Cell width="66.7%" height={24}>
                        {field("Cell #:", get("Cell"))}
                    </Cell>
                    <Cell flex={1} height={24}>
                        {field("Alt. #:", get("Alt"))}
                    </Cell>
                </Row>
                <Row>
                    <Cell flex={1} height={24}>
                        {field("Email:", get("Email"))}
                    </Cell>
                </Row>
            </View>
        );
    };

    const initialled = (
        key: SalesTermKey,
        initials: string | null | undefined,
        align?: "right"
    ) => (
        <SheetText size={9} serif align={align} style={{ lineHeight: 11.25 }}>
            {term(key).heading ? (
                <Text style={{ fontWeight: "700", textDecorationLine: "underline" }}>
                    {term(key).heading}:{" "}
                </Text>
            ) : null}
            {RenderTermText(term(key).text)}{" "}
            <Text style={{ fontWeight: "700" }}>
                INITIAL <Blank value={initials} />
            </Text>
        </SheetText>
    );

    const itemCell = (
        content: React.ReactNode,
        width: string | undefined,
        align: "left" | "center" | "right" = "left",
        extra?: object
    ) => (
        <Cell
            width={width as `${number}%` | undefined}
            flex={width ? undefined : 1}
            height={rowPx + ROW_ROOM}
            align={align}
            middle={compact}
            style={[compact ? { paddingVertical: 0 } : null, extra]}
        >
            {content}
        </Cell>
    );

    const item = (text: React.ReactNode, align?: "left" | "center" | "right", bold = false) => (
        <SheetText size={rowFont} align={align} semibold={bold}>
            {text}
        </SheetText>
    );

    // The comments, payments and totals block: comments on the left, then four columns - method,
    // amount, total label, total - so each payment row lines up with the headings above it.
    // Widths within the right-hand part, which is 54% of the sheet.
    const pw = { method: "27.8%", amount: "20.4%", label: "27.8%" } as const;

    return (
        <View
            ref={sheetRef}
            collapsable={false}
            style={{ width: SHEET_WIDTH, backgroundColor: "#fff", padding: 16, overflow: "hidden" }}
        >
            {/* An unfinished order is stamped across the whole sheet so a printed copy can never
                be mistaken for a final sale. */}
            {notice && (
                <View
                    pointerEvents="none"
                    style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        right: 0,
                        bottom: 0,
                        alignItems: "center",
                        justifyContent: "center",
                        zIndex: 10,
                    }}
                >
                    <Text
                        style={{
                            // Small enough that NOT COMPLETED fits across the sheet in full.
                            fontSize: 64,
                            fontWeight: "900",
                            letterSpacing: 6,
                            color: "rgba(220, 38, 38, 0.2)",
                            transform: [{ rotate: "-30deg" }],
                        }}
                        numberOfLines={1}
                    >
                        {notice.stamp}
                    </Text>
                </View>
            )}

            {/* Masthead */}
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <View>
                    <SheetText size={22} bold>
                        {settings.companyName}
                    </SheetText>
                    <SheetText size={11} bold>
                        Customer Service: {settings.customerServicePhone}
                    </SheetText>
                </View>
                <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
                    <SheetText size={15} bold color="#dc2626">
                        N
                    </SheetText>
                    <SheetText
                        size={9}
                        bold
                        color="#dc2626"
                        style={{ textDecorationLine: "underline" }}
                    >
                        o
                    </SheetText>
                    <SheetText size={15} bold color="#dc2626">
                        {" "}
                        {order.orderNumber}
                    </SheetText>
                </View>
            </View>

            {notice && (
                <View
                    style={{
                        marginTop: 4,
                        borderWidth: 2,
                        borderColor: "#dc2626",
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                    }}
                >
                    <SheetText size={11} bold color="#b91c1c" align="center">
                        {notice.stamp} - NOT A FINAL SALES SHEET. {notice.detail}
                    </SheetText>
                </View>
            )}

            {/* Header row */}
            <View style={{ marginTop: 4 }}>
                <Row>
                    {[
                        ["Sale Date", "14%"],
                        ["Organization", "22%"],
                        ["Advertising Source", "20%"],
                        ["Referral Name", "22%"],
                        ["CFS Rep Name", undefined],
                    ].map(([text, width]) => (
                        <Cell
                            key={text}
                            width={width as `${number}%` | undefined}
                            flex={width ? undefined : 1}
                            align="center"
                        >
                            <SheetText semibold>{text}</SheetText>
                        </Cell>
                    ))}
                </Row>
                <Row>
                    <Cell width="14%" height={28} align="center" middle>
                        <SheetText size={11}>{FormatShortDate(order.saleDate)}</SheetText>
                    </Cell>
                    <Cell width="22%" height={28} align="center" middle>
                        <SheetText size={11}>{order.organization}</SheetText>
                    </Cell>
                    <Cell width="20%" height={28} align="center" middle>
                        <SheetText size={11}>{order.advertisingSource}</SheetText>
                    </Cell>
                    <Cell width="22%" height={28} align="center" middle>
                        <SheetText size={11}>{order.referralName}</SheetText>
                    </Cell>
                    <Cell flex={1} height={28} align="center" middle>
                        {showCheckout ? (
                            <>
                                {salesName ? (
                                    <SheetText size={11} align="center">
                                        <SheetText size={8} bold>
                                            SALES:{" "}
                                        </SheetText>
                                        {salesName}
                                    </SheetText>
                                ) : null}
                                <SheetText size={11} align="center">
                                    <SheetText size={8} bold>
                                        CHECKOUT:{" "}
                                    </SheetText>
                                    {checkoutName}
                                </SheetText>
                            </>
                        ) : (
                            <SheetText size={11} align="center">
                                {salesName || checkoutName}
                            </SheetText>
                        )}
                    </Cell>
                </Row>
            </View>

            {/* Billing and delivery blocks */}
            <View style={{ marginTop: 4 }}>
                <Row>
                    <Cell width="50%" align="center">
                        <SheetText size={11} semibold>
                            Customer Billing Name and Address
                        </SheetText>
                    </Cell>
                    <Cell flex={1} align="center">
                        <SheetText size={11} semibold>
                            Delivery Address (If different from billing)
                        </SheetText>
                    </Cell>
                </Row>
                <Row>
                    <Cell width="50%" padded={false}>
                        <View style={{ width: "100%" }}>{addressBlock("billing")}</View>
                    </Cell>
                    <Cell flex={1} padded={false}>
                        <View style={{ width: "100%" }}>{addressBlock("delivery")}</View>
                    </Cell>
                </Row>
            </View>
            <View style={{ marginTop: 2 }}>
                {initialled("customerInfo", PrintedInitials(order, "customerInfo"), "right")}
            </View>

            {/* Line items */}
            <View style={{ marginTop: 4 }}>
                <Row>
                    <Cell width={COLUMNS.brand} align="center">
                        <SheetText semibold>Brand</SheetText>
                    </Cell>
                    <Cell width={COLUMNS.size} align="center">
                        <SheetText semibold>Size</SheetText>
                    </Cell>
                    <Cell flex={1} align="center">
                        <SheetText semibold>
                            Description{" "}
                            <SheetText size={7}>(model name, type, matt, box)</SheetText>
                        </SheetText>
                    </Cell>
                    <Cell width={COLUMNS.qty} align="center">
                        <SheetText semibold>Qty</SheetText>
                    </Cell>
                    <Cell width={COLUMNS.takeWith} align="center">
                        <SheetText size={8} semibold align="center">
                            Take{"\n"}With
                        </SheetText>
                    </Cell>
                    <Cell width={COLUMNS.unit} align="center">
                        <SheetText semibold>Unit Price</SheetText>
                    </Cell>
                    <Cell width={COLUMNS.discount} align="center">
                        <SheetText semibold>Discount</SheetText>
                    </Cell>
                    <Cell width={COLUMNS.sale} align="center">
                        <SheetText semibold>Sale Price</SheetText>
                    </Cell>
                    <Cell width={COLUMNS.total} align="center">
                        <SheetText semibold>Total</SheetText>
                    </Cell>
                </Row>

                {lines.map((line) => (
                    <Fragment key={line.id}>
                        <Row>
                            {itemCell(item(line.brand), COLUMNS.brand)}
                            {itemCell(item(line.size, "center"), COLUMNS.size, "center")}
                            {itemCell(
                                item(
                                    <>
                                        {line.lineType === "Delivery" && (
                                            <SheetText size={8} bold>
                                                SHIP:{" "}
                                            </SheetText>
                                        )}
                                        {line.lineType === "Upcharge" && (
                                            <SheetText size={8} bold>
                                                UPCHARGE:{" "}
                                            </SheetText>
                                        )}
                                        {line.description}
                                        {ChoicesText(line.choices) ? (
                                            <Text style={{ fontWeight: "600" }}>
                                                {" "}
                                                - {ChoicesText(line.choices)}
                                            </Text>
                                        ) : null}
                                        {line.lineType === "Included" && (
                                            <SheetText size={9} italic>
                                                {" "}
                                                (included)
                                            </SheetText>
                                        )}
                                    </>
                                ),
                                undefined,
                                "left",
                                line.parentLineId ? { paddingLeft: 16 } : undefined
                            )}
                            {itemCell(
                                item(line.lineType === "Delivery" ? "" : line.quantity, "center"),
                                COLUMNS.qty,
                                "center"
                            )}
                            {itemCell(
                                item(line.takeWith ? "X" : "", "center"),
                                COLUMNS.takeWith,
                                "center"
                            )}
                            {itemCell(
                                item(
                                    line.lineType === "Included"
                                        ? "Incl."
                                        : FormatCurrency(line.unitPrice),
                                    "right"
                                ),
                                COLUMNS.unit,
                                "right"
                            )}
                            {/* A catalog sale and the rep's own discount both show, e.g. "20% + $100". */}
                            {itemCell(
                                item(LineDiscountText(line), "center"),
                                COLUMNS.discount,
                                "center"
                            )}
                            {itemCell(
                                item(
                                    LineHasDiscount(line) ? FormatCurrency(line.salePrice) : "",
                                    "right"
                                ),
                                COLUMNS.sale,
                                "right"
                            )}
                            {itemCell(
                                item(
                                    line.lineType === "Included"
                                        ? "Incl."
                                        : FormatCurrency(line.lineTotal),
                                    "right",
                                    true
                                ),
                                COLUMNS.total,
                                "right"
                            )}
                        </Row>
                        {IsMattressWithoutWarranty(line) ? (
                            <Row>
                                <Cell width={COLUMNS.brand} />
                                <Cell width={COLUMNS.size} />
                                <Cell flex={1} style={{ paddingLeft: 16 }}>
                                    <SheetText size={rowFont}>
                                        <SheetText size={8} bold>
                                            NO WARRANTY:{" "}
                                        </SheetText>
                                        {NoWarrantyLineText}
                                    </SheetText>
                                </Cell>
                            </Row>
                        ) : null}
                        {line.notes ? (
                            <Row>
                                <Cell width={COLUMNS.brand} />
                                <Cell width={COLUMNS.size} />
                                <Cell flex={1} style={{ paddingLeft: 16 }}>
                                    <SheetText size={rowFont} italic>
                                        <SheetText size={8} bold>
                                            NOTE:{" "}
                                        </SheetText>
                                        {line.notes}
                                    </SheetText>
                                </Cell>
                            </Row>
                        ) : null}
                    </Fragment>
                ))}

                {Array.from({ length: blanks }).map((_, index) => (
                    <Row key={`blank-${index}`}>
                        {[
                            COLUMNS.brand,
                            COLUMNS.size,
                            undefined,
                            COLUMNS.qty,
                            COLUMNS.takeWith,
                            COLUMNS.unit,
                            COLUMNS.discount,
                            COLUMNS.sale,
                            COLUMNS.total,
                        ].map((width, col) => (
                            <Cell
                                key={col}
                                width={width}
                                flex={width ? undefined : 1}
                                height={rowPx + ROW_ROOM}
                            />
                        ))}
                    </Row>
                ))}
            </View>

            {/* Comments, payment options and totals */}
            <View style={{ marginTop: 4, flexDirection: "row" }}>
                <View style={{ width: "46%" }}>
                    <Row>
                        <Cell flex={1} align="center">
                            <SheetText semibold>Comments:</SheetText>
                        </Cell>
                    </Row>
                    <Row style={{ flex: 1 }}>
                        <Cell flex={1}>
                            <SheetText size={11}>{order.comments}</SheetText>
                            {financing.map((financed, index) => (
                                <SheetText key={index} size={11} semibold>
                                    {financed}
                                </SheetText>
                            ))}
                        </Cell>
                    </Row>
                </View>
                <View style={{ flex: 1 }}>
                    <Row>
                        <Cell width="48.2%" align="center">
                            <SheetText semibold>Payment Options</SheetText>
                        </Cell>
                        <Cell width={pw.label}>
                            <SheetText semibold>Subtotal</SheetText>
                        </Cell>
                        <Cell flex={1} align="right">
                            <SheetText>{FormatCurrency(order.subtotal)}</SheetText>
                        </Cell>
                    </Row>
                    {paymentRows.map(({ method, amount, totalLabel, total, bold }) => (
                        <Row key={method}>
                            <Cell width={pw.method} align="center">
                                <SheetText semibold>{method}</SheetText>
                            </Cell>
                            <Cell width={pw.amount} align="right">
                                <SheetText>{amount}</SheetText>
                            </Cell>
                            <Cell width={pw.label}>
                                <SheetText
                                    size={totalLabel === "CC Processing Fee" ? 9 : 10}
                                    semibold
                                >
                                    {totalLabel || " "}
                                </SheetText>
                            </Cell>
                            <Cell flex={1} align="right">
                                <SheetText bold={bold}>{total}</SheetText>
                            </Cell>
                        </Row>
                    ))}
                </View>
            </View>

            {/* Acknowledgements: the wording set under Settings, or the copy kept with a completed sale */}
            <View style={{ marginTop: 8, gap: 4 }}>
                {initialled("warranty", PrintedInitials(order, "warranty"))}
                {initialled("dropShip", PrintedInitials(order, "dropShip"))}
                {initialled("advisory", PrintedInitials(order, "advisory"))}
            </View>

            {/* A mattress sold without a warranty: the customer signs beneath this */}
            {noWarranty.length > 0 && (
                <View
                    style={{
                        marginTop: 4,
                        borderWidth: 2,
                        borderColor: "#000",
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                    }}
                >
                    <SheetText size={9} serif>
                        <SheetText size={9} serif bold style={{ textDecorationLine: "underline" }}>
                            NO WARRANTY:
                        </SheetText>{" "}
                        <SheetText size={9} serif bold>
                            {noWarranty.join("; ")}.
                        </SheetText>{" "}
                        {NoWarrantySignatureText}
                    </SheetText>
                </View>
            )}

            {/* Signature row */}
            <View style={{ marginTop: 4 }}>
                <Row>
                    <Cell
                        width="45%"
                        height={34}
                        style={{ flexDirection: "row", justifyContent: "space-between" }}
                    >
                        <SheetText>
                            <FieldLabel>Customer Signature:</FieldLabel>
                        </SheetText>
                        {order.customerSignature ? (
                            <Image
                                source={{ uri: order.customerSignature }}
                                contentFit="contain"
                                style={{ width: 160, height: 30 }}
                            />
                        ) : null}
                    </Cell>
                    <Cell width="35%" height={34}>
                        <SheetText size={11}>
                            <FieldLabel>Customer Name:</FieldLabel>
                            {order.customerSignatureName}
                        </SheetText>
                    </Cell>
                    <Cell flex={1} height={34}>
                        <SheetText size={11}>
                            <FieldLabel>Date:</FieldLabel>
                            {FormatStampDate(order.signedDate)}
                        </SheetText>
                    </Cell>
                </Row>
            </View>

            <View style={{ marginTop: 6, flexDirection: "row", gap: 16 }}>
                <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end" }}>
                    <SheetText bold>RECEIVED BY: </SheetText>
                    <View
                        style={{ flex: 1, borderBottomWidth: 1, borderColor: "#000", height: 12 }}
                    />
                </View>
                <View style={{ flex: 1, flexDirection: "row", alignItems: "flex-end" }}>
                    <SheetText bold>Date: </SheetText>
                    <View
                        style={{ flex: 1, borderBottomWidth: 1, borderColor: "#000", height: 12 }}
                    />
                </View>
            </View>
        </View>
    );
};

export default ReceiptSheet;
