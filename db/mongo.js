const dns = require('dns');
const mongoose = require('mongoose');
const { menu: seedMenu, offers: seedOffers } = require('../seedData');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/smart-cafe';

const menuItemSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    name: String,
    category: String,
    description: String,
    price: Number,
    calories: Number,
    protein: Number,
    inStock: Boolean,
    quantity: Number,
    ordersCount: { type: Number, default: 0 },
    tags: [String],
    story: String,
    sortOrder: { type: Number, default: 0 }
  },
  { collection: 'menuitems' }
);

const offerSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    title: String,
    description: String,
    active: { type: Boolean, default: true }
  },
  { collection: 'offers' }
);

const orderSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    table: String,
    tableNumber: String,
    items: [mongoose.Schema.Types.Mixed],
    status: String,
    total: Number,
    createdAt: String
  },
  { collection: 'orders' }
);

const feedbackSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    orderId: String,
    table: mongoose.Schema.Types.Mixed,
    rating: Number,
    message: String,
    createdAt: String
  },
  { collection: 'feedback' }
);

const supportMessageSchema = new mongoose.Schema(
  {
    id: { type: String, required: true, unique: true },
    table: mongoose.Schema.Types.Mixed,
    orderId: String,
    message: String,
    createdAt: String
  },
  { collection: 'supportmessages' }
);

const counterSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    seq: { type: Number, default: 0 }
  },
  { collection: 'counters' }
);

const MenuItem = mongoose.model('MenuItem', menuItemSchema);
const Offer = mongoose.model('Offer', offerSchema);
const Order = mongoose.model('Order', orderSchema);
const Feedback = mongoose.model('Feedback', feedbackSchema);
const SupportMessage = mongoose.model('SupportMessage', supportMessageSchema);
const Counter = mongoose.model('Counter', counterSchema);

function menuLeanToClient(row) {
  if (!row) return row;
  const { _id, __v, sortOrder, ...rest } = row;
  return rest;
}

function orderLeanToClient(row) {
  if (!row) return row;
  const { _id, __v, ...rest } = row;
  return rest;
}

async function connectMongo() {
  mongoose.set('strictQuery', true);
  // Node on some Windows setups fails SRV lookup (querySrv ECONNREFUSED) while nslookup works.
  // Using public DNS for this process fixes that unless MONGODB_USE_SYSTEM_DNS=1.
  if (
    MONGODB_URI.startsWith('mongodb+srv://') &&
    process.env.MONGODB_USE_SYSTEM_DNS !== '1'
  ) {
    dns.setServers(['8.8.8.8', '8.8.4.4']);
  }
  await mongoose.connect(MONGODB_URI, {
    serverSelectionTimeoutMS: 15000,
    connectTimeoutMS: 15000
  });
  console.log('MongoDB connected');
}

/** If the DB already has menu data but counter docs are missing, create them so new orders/offers get unique IDs. */
async function ensureCountersIfNeeded() {
  const menuCount = await MenuItem.countDocuments();
  if (menuCount === 0) return;

  let orderMax = 0;
  for (const o of await Order.find({}, { id: 1 }).lean()) {
    const m = /^ORD-(\d+)$/.exec(o.id || '');
    if (m) orderMax = Math.max(orderMax, parseInt(m[1], 10));
  }
  let feedbackMax = 0;
  for (const f of await Feedback.find({}, { id: 1 }).lean()) {
    const m = /^FB-(\d+)$/.exec(f.id || '');
    if (m) feedbackMax = Math.max(feedbackMax, parseInt(m[1], 10));
  }
  let msgMax = 0;
  for (const s of await SupportMessage.find({}, { id: 1 }).lean()) {
    const m = /^MSG-(\d+)$/.exec(s.id || '');
    if (m) msgMax = Math.max(msgMax, parseInt(m[1], 10));
  }
  let offerMax = 0;
  for (const off of await Offer.find({}, { id: 1 }).lean()) {
    const m = /^offer-(\d+)$/.exec(off.id || '');
    if (m) offerMax = Math.max(offerMax, parseInt(m[1], 10));
  }

  const pairs = [
    ['orderId', orderMax],
    ['feedbackId', feedbackMax],
    ['supportMessageId', msgMax],
    ['offerId', offerMax]
  ];
  for (const [_id, seq] of pairs) {
    if (await Counter.exists({ _id })) continue;
    await Counter.create({ _id, seq });
  }
}

async function seedIfEmpty() {
  const count = await MenuItem.countDocuments();
  if (count > 0) return;

  const menuDocs = seedMenu.map((item, i) => ({
    ...item,
    sortOrder: i,
    ordersCount: item.ordersCount ?? 0
  }));
  await MenuItem.insertMany(menuDocs);
  await Offer.insertMany(seedOffers);
  await Counter.insertMany([
    { _id: 'orderId', seq: 0 },
    { _id: 'feedbackId', seq: 0 },
    { _id: 'supportMessageId', seq: 0 },
    { _id: 'offerId', seq: seedOffers.length }
  ]);
  console.log('Database seeded with initial menu and offers.');
}

async function getNextSequence(name) {
  const doc = await Counter.findOneAndUpdate(
    { _id: name },
    { $inc: { seq: 1 } },
    { new: true, upsert: true }
  );
  return doc.seq;
}

async function getMenuForApi() {
  const rows = await MenuItem.find().sort({ sortOrder: 1 }).lean();
  return rows.map(menuLeanToClient);
}

async function getActiveOffersForApi() {
  const rows = await Offer.find({ active: true }).lean();
  return rows.map((row) => {
    const o = { ...row };
    delete o._id;
    delete o.__v;
    return o;
  });
}

async function calculateOrderTotal(items) {
  const ids = [...new Set(items.map((it) => it.id))];
  const menuRows = await MenuItem.find({ id: { $in: ids } }).lean();
  const byId = Object.fromEntries(menuRows.map((m) => [m.id, m]));
  let total = 0;
  const detailedItems = items
    .map((it) => {
      const menuItem = byId[it.id];
      if (!menuItem) return null;
      const lineTotal = menuItem.price * it.quantity;
      total += lineTotal;
      return {
        id: menuItem.id,
        name: menuItem.name,
        price: menuItem.price,
        quantity: it.quantity,
        calories: menuItem.calories,
        protein: menuItem.protein,
        lineTotal
      };
    })
    .filter(Boolean);
  return { total, detailedItems };
}

async function countActiveCrowdOrders() {
  return Order.countDocuments({
    status: { $in: ['Pending', 'Preparing', 'In-Preparation'] }
  });
}

async function menuDocToClientDoc(doc) {
  const lean = doc.toObject ? doc.toObject() : doc;
  return menuLeanToClient(lean);
}

module.exports = {
  connectMongo,
  seedIfEmpty,
  ensureCountersIfNeeded,
  getNextSequence,
  getMenuForApi,
  getActiveOffersForApi,
  calculateOrderTotal,
  menuLeanToClient,
  orderLeanToClient,
  menuDocToClientDoc,
  countActiveCrowdOrders,
  MenuItem,
  Offer,
  Order,
  Feedback,
  SupportMessage
};
