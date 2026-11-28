// An event filed under the "Other" category (Category.isOther) carries the name its organizer
// typed in Event.customCategory. Everywhere an event is shown, that name is what readers
// should see - so every module's event shape passes through this one helper instead of each
// screen working it out.
//
// Selects must include `customCategory: true` and `category: { select: { ..., isOther: true } }`.

/** The category name to show: the organizer's own name for "Other", else the category's. */
function categoryName(category, customCategory) {
  if (!category) return null;
  return category.isOther && customCategory ? customCategory : category.name;
}

/**
 * Returns the event with `category.name` replaced for "Other" events. `customCategory` stays
 * on the event (null when unused) so edit forms can show what was typed.
 */
function withDisplayCategory(event) {
  if (!event || !event.category) return event;
  const customCategory = event.customCategory ?? null;
  return {
    ...event,
    customCategory,
    category: { ...event.category, name: categoryName(event.category, customCategory) },
  };
}

module.exports = { categoryName, withDisplayCategory };
