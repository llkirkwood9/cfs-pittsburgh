using System.Linq.Expressions;
using api.Catalog;
using api.Data;
using api.Models;
using Microsoft.EntityFrameworkCore;

namespace api.Inventory
{
    /// <summary>
    /// Stock rules for Take With sales. A tracked item can only go home with the customer when the
    /// cart has enough of it, and a size left out of inventory - not kept at the cart - never can;
    /// otherwise it has to be shipped. Stock is kept per territory - each territory's cart carries
    /// its own - and is drawn down when the sale is completed and
    /// put back if a completed sale is reopened or voided. Within a territory it is kept per size,
    /// or per size and combination of choices for selections that count stock (such as sheet
    /// colors), so each demand is keyed by both.
    /// </summary>
    public static class InventoryRules
    {
        #region Public Methods

        /// <summary>
        /// Copies each bundle line's Take With box onto its included items, since anything in the
        /// bundle leaves the building the same way the bundle does.
        /// </summary>
        /// <param name="order">Order with its lines loaded</param>
        public static void SyncIncludedTakeWith(Order order)
        {
            foreach (var included in order.Lines.Where(l => l.LineType == OrderLineType.Included))
            {
                var parent = order.Lines.FirstOrDefault(l => l.Id == included.ParentLineId);
                if (parent != null)
                    included.TakeWith = parent.TakeWith;
            }
        }

        /// <summary>
        /// Units the order sends home as Take With, by size and combination of choices.
        /// </summary>
        /// <param name="lines">Order lines</param>
        /// <returns>(Variant id, stock key) to quantity.</returns>
        public static Dictionary<(int VariantId, string StockKey), int> TakeWithDemand(IEnumerable<OrderLine> lines)
        {
            return lines
                .Where(l => l.TakeWith
                            && l.ProductVariantId != null
                            && l.LineType is OrderLineType.Product or OrderLineType.Included)
                .GroupBy(l => (l.ProductVariantId!.Value, l.StockKey ?? ""))
                .ToDictionary(g => g.Key, g => g.Sum(l => l.Quantity));
        }

        /// <summary>
        /// A territory's on-hand counts for some sizes, by size and combination of counted choices
        /// (the empty key for a size counted on its own). Anything it has never counted has none.
        /// </summary>
        /// <param name="db">EF context</param>
        /// <param name="territoryId">The territory</param>
        /// <param name="variantIds">The sizes</param>
        /// <returns>(Variant id, stock key) to units on hand.</returns>
        public static async Task<Dictionary<(int VariantId, string StockKey), int>> OnHandAsync(
            ApplicationDbContext db, int territoryId, IReadOnlyCollection<int> variantIds)
        {
            var rows = await db.InventoryStocks.AsNoTracking()
                .Where(s => s.TerritoryId == territoryId && s.ProductVariantId != null && variantIds.Contains(s.ProductVariantId.Value))
                .Select(s => new { ProductVariantId = s.ProductVariantId!.Value, s.StockKey, s.QuantityOnHand })
                .ToListAsync();
            return rows.ToDictionary(s => (s.ProductVariantId, s.StockKey), s => s.QuantityOnHand);
        }

        /// <summary>
        /// The tracked stock row for a size (and combination of counted choices) in a territory,
        /// created at zero if it has none yet. The caller saves.
        /// </summary>
        /// <param name="db">EF context</param>
        /// <param name="territoryId">The territory</param>
        /// <param name="variantId">The size</param>
        /// <param name="stockKey">The combination of counted choices; empty for the size itself</param>
        /// <returns>The row, tracked.</returns>
        public static async Task<InventoryStock> StockRowAsync(ApplicationDbContext db, int territoryId, int variantId, string? stockKey = "")
        {
            var key = stockKey ?? "";
            var row = db.InventoryStocks.Local.FirstOrDefault(s => s.TerritoryId == territoryId && s.ProductVariantId == variantId && s.StockKey == key)
                      ?? await db.InventoryStocks.FirstOrDefaultAsync(s => s.TerritoryId == territoryId && s.ProductVariantId == variantId && s.StockKey == key);
            if (row == null)
            {
                row = new InventoryStock { TerritoryId = territoryId, ProductVariantId = variantId, StockKey = key, QuantityOnHand = 0 };
                db.InventoryStocks.Add(row);
            }
            return row;
        }

        /// <summary>
        /// Records a change to a stock row, after the row has been changed: what changed, by how
        /// much, what it came to and who did it. The caller saves.
        /// </summary>
        /// <param name="db">EF context</param>
        /// <param name="stock">The stock row, already changed</param>
        /// <param name="kind">What sort of change</param>
        /// <param name="change">Units added (or taken away, when negative)</param>
        /// <param name="userId">Crew member making the change</param>
        /// <param name="userName">Their name</param>
        /// <param name="note">A note for the history, if any</param>
        /// <param name="orderId">The order behind it, if any</param>
        /// <param name="eventId">The event it happened at, if any</param>
        /// <returns>The new history row.</returns>
        public static InventoryAdjustment Record(ApplicationDbContext db, InventoryStock stock, InventoryChangeKind kind, int change,
            int? userId, string? userName, string? note, int? orderId = null, int? eventId = null)
        {
            var row = new InventoryAdjustment
            {
                TerritoryId = stock.TerritoryId,
                ProductVariantId = stock.ProductVariantId,
                StockKey = stock.StockKey,
                Kind = kind,
                Change = change,
                QuantityAfter = stock.QuantityOnHand,
                OrderId = orderId,
                EventId = eventId,
                UserId = userId,
                UserName = userName,
                Note = note,
            };
            db.InventoryAdjustments.Add(row);
            return row;
        }

        /// <summary>
        /// Checks that every tracked Take With item on the order is in stock in its territory.
        /// Included items are first given their bundle's Take With box, since they leave the
        /// building the same way.
        /// </summary>
        /// <param name="db">EF context</param>
        /// <param name="order">Order with its lines and event loaded</param>
        /// <param name="pending">A line about to be added, not on the order yet</param>
        /// <param name="extra">Additional demand not yet on the order, such as a bundle's items</param>
        /// <returns>A message for the rep when something is short, otherwise null.</returns>
        public static async Task<string?> CheckStockAsync(
            ApplicationDbContext db,
            Order order,
            OrderLine? pending = null,
            IEnumerable<KeyValuePair<(int VariantId, string StockKey), int>>? extra = null)
        {
            SyncIncludedTakeWith(order);
            var territoryId = order.Event!.TerritoryId;
            var demand = TakeWithDemand(pending == null ? order.Lines : order.Lines.Append(pending));
            foreach (var (key, quantity) in extra ?? [])
                demand[key] = demand.GetValueOrDefault(key) + quantity;

            if (demand.Count == 0)
                return null;

            var ids = demand.Keys.Select(k => k.VariantId).Distinct().ToList();

            // A size left out of inventory isn't kept at the cart, so it can't go home today.
            var notKept = await db.ProductVariants
                .Include(v => v.Product)
                .ThenInclude(p => p!.Options)
                .ThenInclude(o => o.Choices)
                .Where(v => ids.Contains(v.Id) && v.Product!.TrackInventory && v.ExcludeFromInventory)
                .FirstOrDefaultAsync();
            if (notKept != null)
                return $"{Describe(notKept, "")} isn't kept at the cart, so it cannot be a Take With. Choose a shipping method instead.";

            var tracked = await LoadTrackedAsync(db, ids);
            var onHand = await OnHandAsync(db, territoryId, ids);

            foreach (var ((variantId, key), wanted) in demand)
            {
                var variant = tracked.FirstOrDefault(v => v.Id == variantId);
                if (variant == null)
                    continue;

                var have = onHand.GetValueOrDefault((variantId, key));
                if (wanted <= have)
                    continue;

                var name = Describe(variant, key);
                return have <= 0
                    ? $"{name} is out of stock, so it cannot be a Take With. Choose a shipping method instead."
                    : $"Only {have} of {name} in stock for Take With. Lower the quantity or choose a shipping method.";
            }

            return null;
        }

        /// <summary>
        /// Whether a size's stock is counted: its product tracks inventory and the size isn't left
        /// out of it.
        /// </summary>
        public static readonly Expression<Func<ProductVariant, bool>> Tracked =
            v => v.Product!.TrackInventory && !v.ExcludeFromInventory;

        /// <summary>
        /// Whether a size's stock is counted (see Tracked), for a size already loaded.
        /// </summary>
        /// <param name="variant">The size, with its product loaded; null for anything else</param>
        /// <returns>True when its stock is counted.</returns>
        public static bool IsTracked(ProductVariant? variant) =>
            variant is { ExcludeFromInventory: false, Product.TrackInventory: true };

        /// <summary>
        /// Whether a size is left out of its tracked product's inventory - not kept at the cart, so
        /// it can't be a Take With.
        /// </summary>
        /// <param name="variant">The size, with its product loaded; null for anything else</param>
        /// <returns>True when it isn't kept at the cart.</returns>
        public static bool NotKept(ProductVariant? variant) =>
            variant is { ExcludeFromInventory: true, Product.TrackInventory: true };

        /// <summary>
        /// Draws the order's tracked Take With items out of its territory's stock and records each
        /// change.
        /// </summary>
        /// <param name="db">EF context</param>
        /// <param name="order">The order being completed</param>
        /// <param name="territoryId">The order's territory</param>
        /// <param name="userId">Crew member completing it</param>
        /// <param name="userName">Their name</param>
        public static async Task DeductForSaleAsync(ApplicationDbContext db, Order order, int territoryId, int? userId, string? userName)
        {
            var demand = TakeWithDemand(order.Lines);
            if (demand.Count == 0)
                return;

            var ids = demand.Keys.Select(k => k.VariantId).Distinct().ToList();
            var tracked = await db.ProductVariants
                .Where(Tracked)
                .Where(v => ids.Contains(v.Id))
                .Select(v => v.Id)
                .ToListAsync();

            foreach (var ((variantId, key), quantity) in demand)
            {
                if (!tracked.Contains(variantId))
                    continue;

                var stock = await StockRowAsync(db, territoryId, variantId, key);
                stock.QuantityOnHand -= quantity;
                Record(db, stock, InventoryChangeKind.Sale, -quantity, userId, userName, $"Order #{order.OrderNumber}",
                    order.Id, order.EventId);
            }
        }

        /// <summary>
        /// Puts back whatever a completed sale drew out of stock, when that sale is reopened or
        /// voided. Works from the recorded changes, so it returns exactly what was taken, to the
        /// territory it was taken from, even if the order or the catalog has changed since.
        /// </summary>
        /// <param name="db">EF context</param>
        /// <param name="order">The order being reopened or voided</param>
        /// <param name="territoryId">The order's territory, for changes recorded before territories</param>
        /// <param name="userId">Crew member making the change</param>
        /// <param name="userName">Their name</param>
        /// <param name="reason">What happened to the order, e.g. "reopened" or "voided"</param>
        public static async Task RestoreForOrderAsync(
            ApplicationDbContext db, Order order, int territoryId, int? userId, string? userName, string reason)
        {
            // History kept detached by a clear and replace has no size to put stock back on until a
            // matching item takes it back, so it is left out.
            var outstanding = await db.InventoryAdjustments
                .Where(a => a.OrderId == order.Id
                            && a.ProductVariantId != null
                            && (a.Kind == InventoryChangeKind.Sale || a.Kind == InventoryChangeKind.Return))
                .GroupBy(a => new { ProductVariantId = a.ProductVariantId!.Value, a.TerritoryId, a.StockKey })
                .Select(g => new { g.Key.ProductVariantId, g.Key.TerritoryId, g.Key.StockKey, Net = g.Sum(a => a.Change) })
                .Where(x => x.Net < 0)
                .ToListAsync();

            foreach (var item in outstanding)
            {
                var quantity = -item.Net;
                var into = item.TerritoryId ?? territoryId;
                var stock = await StockRowAsync(db, into, item.ProductVariantId, item.StockKey);
                stock.QuantityOnHand += quantity;
                Record(db, stock, InventoryChangeKind.Return, quantity, userId, userName, $"Order #{order.OrderNumber} {reason}",
                    order.Id, order.EventId);
            }
        }

        #endregion

        #region Private Methods

        /// <summary>
        /// The tracked sizes among some variant ids, with their product's selections loaded. A size
        /// left out of its product's inventory is not tracked.
        /// </summary>
        private static Task<List<ProductVariant>> LoadTrackedAsync(ApplicationDbContext db, List<int> ids) =>
            db.ProductVariants
                .Include(v => v.Product)
                .ThenInclude(p => p!.Options)
                .ThenInclude(o => o.Choices)
                .Where(Tracked)
                .Where(v => ids.Contains(v.Id))
                .ToListAsync();

        /// <summary>
        /// A short name for a variant in a message, e.g. "Luxury Sheets - Queen (Gray)".
        /// </summary>
        /// <param name="variant">Variant with its product (and its selections) loaded</param>
        /// <param name="key">The stock key</param>
        /// <returns>The name.</returns>
        private static string Describe(ProductVariant variant, string key)
        {
            var name = variant.Product?.Name ?? "This item";
            if (!string.IsNullOrWhiteSpace(variant.Size))
                name = $"{name} - {variant.Size}";
            var label = variant.Product == null ? "" : Choices.LabelFor(variant.Product, key);
            return label.Length == 0 ? name : $"{name} ({label})";
        }

        #endregion
    }
}
