using System.Text.Json;
using api.Catalog;
using api.Data;
using api.Models;
using Microsoft.EntityFrameworkCore;

namespace api.Inventory
{
    /// <summary>
    /// Stock counts and inventory history kept through a clear and replace of the catalog. The
    /// sizes they belonged to are deleted, so each row is detached first: its size link is cleared
    /// and the item it was for is recorded by name - territory, brand, product, size, configuration
    /// and counted choices. Whenever a matching item is in the catalog again - rebuilt by the
    /// restore itself, added, edited or copied in later - the rows are linked to it, so its count
    /// and history carry on as if nothing had happened.
    /// </summary>
    public static class DetachedInventory
    {
        #region Private Types

        /// <summary>The item a detached row was for, as recorded.</summary>
        private sealed record Item(int? TerritoryId, string Brand, string Name, string Size, string Configuration, string Choices);

        /// <summary>A counted choice, by name, as recorded in DetachedChoices.</summary>
        private sealed record NamedChoice(string Option, string Choice);

        #endregion

        #region Public Methods

        /// <summary>
        /// Detaches every stock count and history row still linked to a size, recording the item
        /// each was for, so the whole catalog can be deleted without them. The caller saves nothing:
        /// the rows are updated in the database directly, inside the caller's transaction.
        /// </summary>
        /// <param name="db">EF context</param>
        /// <returns>How many sizes (and combinations of counted choices) had a count or history kept.</returns>
        public static async Task<int> DetachAllAsync(ApplicationDbContext db)
        {
            var stockPairs = await db.InventoryStocks
                .Where(s => s.ProductVariantId != null)
                .Select(s => new { VariantId = s.ProductVariantId!.Value, s.StockKey })
                .Distinct()
                .ToListAsync();
            var historyPairs = await db.InventoryAdjustments
                .Where(a => a.ProductVariantId != null)
                .Select(a => new { VariantId = a.ProductVariantId!.Value, a.StockKey })
                .Distinct()
                .ToListAsync();
            var pairs = stockPairs.Concat(historyPairs).Distinct().ToList();
            if (pairs.Count == 0)
                return 0;

            var variantIds = pairs.Select(p => p.VariantId).Distinct().ToList();
            var variants = await db.ProductVariants
                .AsNoTracking()
                .Include(v => v.Product)
                .ThenInclude(p => p!.Options)
                .ThenInclude(o => o.Choices)
                .AsSplitQuery()
                .Where(v => variantIds.Contains(v.Id))
                .ToDictionaryAsync(v => v.Id);

            foreach (var pair in pairs)
            {
                var variant = variants[pair.VariantId];
                var product = variant.Product!;
                var variantId = pair.VariantId;
                var key = pair.StockKey;
                var brand = product.Brand.Trim();
                var name = product.Name.Trim();
                var size = variant.Size.Trim();
                var configuration = variant.Configuration?.Trim() ?? string.Empty;
                var choices = ChoicesFor(product, key);
                var territoryId = product.TerritoryId;

                await db.InventoryStocks
                    .Where(s => s.ProductVariantId == variantId && s.StockKey == key)
                    .ExecuteUpdateAsync(u => u
                        .SetProperty(s => s.ProductVariantId, (int?)null)
                        .SetProperty(s => s.DetachedBrand, brand)
                        .SetProperty(s => s.DetachedName, name)
                        .SetProperty(s => s.DetachedSize, size)
                        .SetProperty(s => s.DetachedConfiguration, configuration)
                        .SetProperty(s => s.DetachedChoices, choices));

                // History from before territories names none: it belonged to its item's territory,
                // which is what it is matched by from now on.
                await db.InventoryAdjustments
                    .Where(a => a.ProductVariantId == variantId && a.StockKey == key)
                    .ExecuteUpdateAsync(u => u
                        .SetProperty(a => a.ProductVariantId, (int?)null)
                        .SetProperty(a => a.TerritoryId, a => a.TerritoryId ?? territoryId)
                        .SetProperty(a => a.DetachedBrand, brand)
                        .SetProperty(a => a.DetachedName, name)
                        .SetProperty(a => a.DetachedSize, size)
                        .SetProperty(a => a.DetachedConfiguration, configuration)
                        .SetProperty(a => a.DetachedChoices, choices));
            }

            return pairs.Count;
        }

        /// <summary>
        /// Links detached counts and history to the items in the catalog that match them: the same
        /// territory, brand, product name, size and configuration (ignoring case and spaces around
        /// them), with selections and choices of the same names for a count kept per choice. An
        /// offered item is preferred to an archived one. When the matching size has been counted
        /// since, that newer count stands and the detached one is dropped; its history is still
        /// linked, so the size's history reads in order.
        /// </summary>
        /// <param name="db">EF context</param>
        /// <param name="productIds">Only match these products (a product just added or edited);
        /// null to match the whole catalog</param>
        /// <returns>How many items were linked up, and how many detached ones are still waiting
        /// for a matching item.</returns>
        public static async Task<(int Relinked, int Waiting)> RelinkAsync(ApplicationDbContext db, IReadOnlyCollection<int>? productIds = null)
        {
            var stock = await db.InventoryStocks
                .Where(s => s.ProductVariantId == null && s.DetachedName != null)
                .ToListAsync();
            var history = await db.InventoryAdjustments
                .Where(a => a.ProductVariantId == null && a.DetachedName != null)
                .Select(a => new { a.TerritoryId, a.DetachedBrand, a.DetachedName, a.DetachedSize, a.DetachedConfiguration, a.DetachedChoices })
                .Distinct()
                .ToListAsync();

            var items = stock
                .Select(s => new Item(s.TerritoryId, s.DetachedBrand ?? "", s.DetachedName!, s.DetachedSize ?? "", s.DetachedConfiguration ?? "", s.DetachedChoices ?? ""))
                .Concat(history.Select(h => new Item(h.TerritoryId, h.DetachedBrand ?? "", h.DetachedName!, h.DetachedSize ?? "", h.DetachedConfiguration ?? "", h.DetachedChoices ?? "")))
                .Distinct()
                .ToList();
            if (items.Count == 0)
                return (0, 0);

            var territories = items.Where(i => i.TerritoryId != null).Select(i => i.TerritoryId).Distinct().ToList();
            var query = db.Products
                .AsNoTracking()
                .Include(p => p.Variants)
                .Include(p => p.Options)
                .ThenInclude(o => o.Choices)
                .AsSplitQuery()
                .Where(p => territories.Contains(p.TerritoryId));
            if (productIds != null)
                query = query.Where(p => productIds.Contains(p.Id));
            var products = await query.ToListAsync();

            var relinked = 0;
            foreach (var item in items)
            {
                if (Find(products, item) is not var (variantId, key))
                    continue;
                relinked++;

                foreach (var row in stock.Where(s => Describe(s) == item))
                {
                    // Counted again since the restore: the newer count is the one on the shelf.
                    var counted = db.InventoryStocks.Local.Any(s => s != row && s.TerritoryId == row.TerritoryId && s.ProductVariantId == variantId && s.StockKey == key)
                                  || await db.InventoryStocks.AnyAsync(s => s.TerritoryId == row.TerritoryId && s.ProductVariantId == variantId && s.StockKey == key);
                    if (counted)
                    {
                        db.InventoryStocks.Remove(row);
                        continue;
                    }

                    row.ProductVariantId = variantId;
                    row.StockKey = key;
                    ClearDetached(row);
                }

                await db.InventoryAdjustments
                    .Where(a => a.ProductVariantId == null
                                && a.TerritoryId == item.TerritoryId
                                && a.DetachedBrand == item.Brand
                                && a.DetachedName == item.Name
                                && a.DetachedSize == item.Size
                                && a.DetachedConfiguration == item.Configuration
                                && a.DetachedChoices == item.Choices)
                    .ExecuteUpdateAsync(u => u
                        .SetProperty(a => a.ProductVariantId, (int?)variantId)
                        .SetProperty(a => a.StockKey, key)
                        .SetProperty(a => a.DetachedBrand, (string?)null)
                        .SetProperty(a => a.DetachedName, (string?)null)
                        .SetProperty(a => a.DetachedSize, (string?)null)
                        .SetProperty(a => a.DetachedConfiguration, (string?)null)
                        .SetProperty(a => a.DetachedChoices, (string?)null));
            }

            if (relinked > 0)
                await db.SaveChangesAsync();

            return (relinked, items.Count - relinked);
        }

        #endregion

        #region Private Methods

        /// <summary>
        /// The size (and stock key) a detached item belongs to now, or null when the catalog has no
        /// match - or has the size but not every counted choice by name.
        /// </summary>
        private static (int VariantId, string StockKey)? Find(List<Product> products, Item item)
        {
            if (item.TerritoryId == null)
                return null;

            var candidates = products
                .Where(p => p.TerritoryId == item.TerritoryId && Same(p.Brand, item.Brand) && Same(p.Name, item.Name))
                .OrderByDescending(p => p.IsActive)
                .ThenBy(p => p.Id);

            foreach (var product in candidates)
            {
                var variant = product.Variants
                    .Where(v => Same(v.Size, item.Size) && Same(v.Configuration, item.Configuration))
                    .OrderByDescending(v => v.IsActive)
                    .ThenBy(v => v.Id)
                    .FirstOrDefault();
                if (variant == null)
                    continue;

                var key = KeyFor(product, item.Choices);
                if (key != null)
                    return (variant.Id, key);
            }

            return null;
        }

        /// <summary>
        /// A recorded set of counted choices as a stock key for this product: each selection and
        /// choice found by name, an offered choice preferred. Null when any of them is missing.
        /// </summary>
        private static string? KeyFor(Product product, string choices)
        {
            if (string.IsNullOrEmpty(choices))
                return string.Empty;

            List<NamedChoice>? named;
            try
            {
                named = JsonSerializer.Deserialize<List<NamedChoice>>(choices);
            }
            catch (JsonException)
            {
                return null;
            }

            var pairs = new List<(int OptionId, int ChoiceId)>();
            foreach (var n in named ?? [])
            {
                var option = product.Options
                    .Where(o => Same(o.Name, n.Option))
                    .OrderByDescending(o => o.TracksStock)
                    .ThenBy(o => o.Id)
                    .FirstOrDefault();
                var choice = option?.Choices
                    .Where(c => Same(c.Name, n.Choice))
                    .OrderByDescending(c => c.IsActive)
                    .ThenBy(c => c.Id)
                    .FirstOrDefault();
                if (option == null || choice == null)
                    return null;
                pairs.Add((option.Id, choice.Id));
            }

            return StockKeys.Build(pairs);
        }

        /// <summary>
        /// A stock key's counted choices by name, as kept in DetachedChoices; empty for the empty key.
        /// A selection or choice that no longer exists is recorded by its id, which never matches.
        /// </summary>
        private static string ChoicesFor(Product product, string key)
        {
            if (string.IsNullOrEmpty(key))
                return string.Empty;

            var named = new List<NamedChoice>();
            foreach (var part in StockKeys.Parts(key))
            {
                if (part is not var (optionId, choiceId))
                    continue;
                var option = product.Options.FirstOrDefault(o => o.Id == optionId);
                var choice = option?.Choices.FirstOrDefault(c => c.Id == choiceId);
                named.Add(new NamedChoice(option?.Name.Trim() ?? $"#{optionId}", choice?.Name.Trim() ?? $"#{choiceId}"));
            }

            return JsonSerializer.Serialize(named.OrderBy(n => CatalogRules.NameKey(n.Option)).ToList());
        }

        private static Item Describe(InventoryStock s) =>
            new(s.TerritoryId, s.DetachedBrand ?? "", s.DetachedName ?? "", s.DetachedSize ?? "", s.DetachedConfiguration ?? "", s.DetachedChoices ?? "");

        private static void ClearDetached(InventoryStock row)
        {
            row.DetachedBrand = null;
            row.DetachedName = null;
            row.DetachedSize = null;
            row.DetachedConfiguration = null;
            row.DetachedChoices = null;
        }

        private static bool Same(string? a, string? b) => CatalogRules.SameName(a, b);

        #endregion
    }
}
