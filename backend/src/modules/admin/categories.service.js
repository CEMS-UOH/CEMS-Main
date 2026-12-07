// FR-19: category CRUD. OWNER: Role 3. Input is already validated by the controller.
const prisma = require('../../lib/prisma');
const { HttpError } = require('../../lib/response');
const { CATEGORY_SELECT, toPublicCategory } = require('./shapes');

const NOT_FOUND = () => new HttpError(404, 'Category not found', 'CATEGORY_NOT_FOUND');
const NAME_TAKEN = () => new HttpError(409, 'A category with this name already exists', 'CATEGORY_NAME_TAKEN');

const listCategories = async () => {
  const categories = await prisma.category.findMany({
    select: { ...CATEGORY_SELECT, _count: { select: { events: true } } },
    orderBy: { name: 'asc' },
  });
  return categories.map(toPublicCategory);
};

async function createCategory({ name, description }) {
  try {
    const category = await prisma.category.create({
      data: { name, description: description || null },
      select: CATEGORY_SELECT,
    });
    return toPublicCategory(category);
  } catch (e) {
    if (e.code === 'P2002') throw NAME_TAKEN();
    throw e;
  }
}

async function updateCategory(id, changes) {
  const existing = await prisma.category.findUnique({ where: { id }, select: { id: true } });
  if (!existing) throw NOT_FOUND();

  try {
    const category = await prisma.category.update({ where: { id }, data: changes, select: CATEGORY_SELECT });
    return toPublicCategory(category);
  } catch (e) {
    if (e.code === 'P2002') throw NAME_TAKEN();
    throw e;
  }
}

/** Blocked while any event still references this category - events.categoryId is required. */
async function deleteCategory(id) {
  const existing = await prisma.category.findUnique({ where: { id }, select: { id: true, isOther: true } });
  if (!existing) throw NOT_FOUND();
  // Organizers need "Other" for anything new; it can be renamed but never removed.
  if (existing.isOther) throw new HttpError(409, 'The Other category cannot be deleted', 'OTHER_CATEGORY_PROTECTED');

  const eventCount = await prisma.event.count({ where: { categoryId: id } });
  if (eventCount > 0) {
    throw new HttpError(409, 'This category still has events and cannot be deleted', 'CATEGORY_HAS_EVENTS');
  }

  await prisma.category.delete({ where: { id } });
}

/** Names organizers typed under "Other", with how many events use each, most used first. */
async function listCustomNames() {
  const rows = await prisma.event.groupBy({
    by: ['customCategory'],
    where: { category: { isOther: true }, customCategory: { not: null } },
    _count: { _all: true },
  });
  return rows.map((r) => ({ name: r.customCategory, count: r._count._all })).sort((a, b) => b.count - a.count);
}

/**
 * Turns a name typed under "Other" into a real category: creates it (or uses the category
 * that already has that name) and moves every "Other" event with that name into it.
 */
async function promoteCustomName(name, description) {
  return prisma.$transaction(async (tx) => {
    const other = await tx.category.findFirst({ where: { isOther: true }, select: { id: true } });
    if (!other) throw NOT_FOUND();
    const existing = await tx.category.findFirst({ where: { name: { equals: name, mode: 'insensitive' } }, select: { id: true, isOther: true } });
    if (existing?.isOther) throw NAME_TAKEN();
    const category =
      existing ?? (await tx.category.create({ data: { name, description: description || null }, select: { id: true } }));
    const { count } = await tx.event.updateMany({
      where: { categoryId: other.id, customCategory: { equals: name, mode: 'insensitive' } },
      data: { categoryId: category.id, customCategory: null },
    });
    const full = await tx.category.findUnique({
      where: { id: category.id },
      select: { ...CATEGORY_SELECT, _count: { select: { events: true } } },
    });
    return { category: toPublicCategory(full), moved: count };
  });
}

module.exports = { listCategories, createCategory, updateCategory, deleteCategory, listCustomNames, promoteCustomName };
