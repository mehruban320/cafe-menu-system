require('dotenv').config();
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const {
  connectMongo,
  seedIfEmpty,
  getNextSequence,
  ensureCountersIfNeeded,
  getMenuForApi,
  getActiveOffersForApi,
  calculateOrderTotal,
  menuDocToClientDoc,
  countActiveCrowdOrders,
  MenuItem,
  Offer,
  Order,
  Feedback,
  SupportMessage
} = require('./db/mongo');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Behind Render/Railway/Fly HTTPS terminators, real client IP/proto come from proxy headers
if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

app.use(express.json());

// --- Socket.io Setup ---
io.on('connection', (socket) => {
  socket.on('joinPortal', (role) => {
    if (['customer', 'admin', 'kitchen'].includes(role)) {
      socket.join(role);
    }
  });

  socket.on('place-order', async (payload) => {
    try {
      if (!payload || !Array.isArray(payload.items) || !payload.items.length) {
        return;
      }

      for (const it of payload.items) {
        const menuItem = await MenuItem.findOne({ id: it.id });
        if (!menuItem || typeof menuItem.quantity !== 'number') continue;

        const orderedQty =
          typeof it.qty === 'number'
            ? it.qty
            : typeof it.quantity === 'number'
            ? it.quantity
            : 0;

        if (!orderedQty || orderedQty <= 0) continue;

        menuItem.quantity -= orderedQty;
        if (menuItem.quantity <= 0) {
          menuItem.quantity = 0;
          menuItem.inStock = false;
        }
        await menuItem.save();
        broadcastInventoryUpdate(await menuDocToClientDoc(menuItem));
      }

      const menu = await getMenuForApi();
      io.to('admin').emit('menu-update', menu);
      io.to('customer').emit('menu-update', menu);
    } catch (err) {
      console.error('place-order', err);
    }
  });

  socket.on('status-update', (payload) => {
    if (!payload || !payload.orderId || !payload.status) {
      return;
    }
    io.emit('order-status-changed', {
      orderId: payload.orderId,
      status: payload.status
    });
  });

  socket.on('submit-feedback', async (payload) => {
    try {
      if (!payload || !payload.orderId || typeof payload.rating !== 'number') {
        return;
      }

      const rating = Math.round(payload.rating);
      if (rating < 1 || rating > 5) return;

      const message =
        typeof payload.message === 'string' ? payload.message.trim() : '';

      const n = await getNextSequence('feedbackId');
      const entry = {
        id: `FB-${n}`,
        orderId: payload.orderId,
        table: payload.table,
        rating,
        message,
        createdAt: new Date().toISOString()
      };

      await Feedback.create(entry);
      io.to('admin').emit('feedback:new', entry);
    } catch (err) {
      console.error('submit-feedback', err);
    }
  });

  socket.on('support-message', async (payload) => {
    try {
      if (!payload || typeof payload.message !== 'string') return;
      const message = payload.message.trim();
      if (!message) return;

      const n = await getNextSequence('supportMessageId');
      const entry = {
        id: `MSG-${n}`,
        table: payload.table,
        orderId: payload.orderId,
        message,
        createdAt: new Date().toISOString()
      };

      await SupportMessage.create(entry);
      io.to('admin').emit('support-message:new', entry);
      io.to('kitchen').emit('support-message:new', entry);
    } catch (err) {
      console.error('support-message', err);
    }
  });
});

function broadcastInventoryUpdate(item) {
  io.to('admin').emit('inventory:update', item);
  io.to('customer').emit('inventory:update', item);
  io.to('kitchen').emit('inventory:update', item);
}

async function broadcastOrderNew(order) {
  io.to('admin').emit('order:new', order);
  io.to('kitchen').emit('order:new', order);
  io.to('customer').emit('order:new', order);
  await emitCrowdStatus();
}

async function broadcastOrderUpdate(order) {
  io.to('admin').emit('order:update', order);
  io.to('kitchen').emit('order:update', order);
  io.to('customer').emit('order:update', order);
  await emitCrowdStatus();
}

async function broadcastOffersUpdate(offers) {
  io.to('customer').emit('offers:update', offers);
  io.to('admin').emit('offers:update', offers);
}

async function calculateCrowdStatus() {
  const activeCount = await countActiveCrowdOrders();
  if (activeCount <= 2) return '☕ Calm';
  if (activeCount <= 4) return '⚡ Moderate';
  return '🔥 High Energy';
}

async function emitCrowdStatus() {
  const status = await calculateCrowdStatus();
  io.emit('crowd-update', status);
}

// --- Static Assets & Portals ---
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir));

app.get('/', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(publicDir, 'admin.html'));
});

app.get('/kitchen', (req, res) => {
  res.sendFile(path.join(publicDir, 'kitchen.html'));
});

// --- Public APIs (Customer) ---
app.get('/api/menu', async (req, res) => {
  try {
    res.json(await getMenuForApi());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/offers', async (req, res) => {
  try {
    res.json(await getActiveOffersForApi());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/orders', async (req, res) => {
  try {
    const { table, items } = req.body;
    if (!table || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Table and items are required.' });
    }

    const { total, detailedItems } = await calculateOrderTotal(items);
    if (detailedItems.length === 0) {
      return res.status(400).json({ error: 'No valid items found.' });
    }

    for (const it of detailedItems) {
      await MenuItem.updateOne({ id: it.id }, { $inc: { ordersCount: it.quantity } });
    }

    const seq = await getNextSequence('orderId');
    const order = {
      id: `ORD-${seq}`,
      table,
      tableNumber: table,
      items: detailedItems,
      status: 'Pending',
      total,
      createdAt: new Date().toISOString()
    };

    await Order.create(order);
    await broadcastOrderNew(order);

    res.json({
      message: 'Order confirmed',
      order
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

// --- Admin Authentication ---
const ADMIN_PASSWORD = 'admin123';
const STATIC_ADMIN_TOKEN = 'smart-cafe-admin-token';

app.post('/api/admin/login', (req, res) => {
  const { password } = req.body;
  if (!password || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  res.json({ token: STATIC_ADMIN_TOKEN });
});

function authenticateAdmin(req, res, next) {
  const token = req.headers['x-admin-token'];
  if (token !== STATIC_ADMIN_TOKEN) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
}

app.get('/api/admin/orders', authenticateAdmin, async (req, res) => {
  try {
    const orders = await Order.find().sort({ createdAt: 1 }).lean();
    const list = orders.map((o) => {
      const { _id, __v, ...rest } = o;
      return rest;
    });
    const revenue = list.reduce((sum, o) => sum + o.total, 0);
    res.json({ orders: list, revenue });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.patch('/api/admin/menu/:id', authenticateAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { price, inStock, quantity } = req.body;
    const item = await MenuItem.findOne({ id });
    if (!item) {
      return res.status(404).json({ error: 'Menu item not found' });
    }

    if (typeof price === 'number') item.price = price;
    if (typeof inStock === 'boolean') item.inStock = inStock;
    if (typeof quantity === 'number') item.quantity = quantity;

    await item.save();
    const plain = await menuDocToClientDoc(item);
    broadcastInventoryUpdate(plain);
    res.json(plain);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.post('/api/admin/offers', authenticateAdmin, async (req, res) => {
  try {
    const { title, description, active = true } = req.body;
    if (!title || !description) {
      return res.status(400).json({ error: 'Title and description are required' });
    }

    const seq = await getNextSequence('offerId');
    const offer = {
      id: `offer-${seq}`,
      title,
      description,
      active
    };
    await Offer.create(offer);
    await broadcastOffersUpdate(await getActiveOffersForApi());
    res.json(offer);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.patch('/api/admin/offers/:id', authenticateAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { title, description, active } = req.body;
    const offer = await Offer.findOne({ id });
    if (!offer) {
      return res.status(404).json({ error: 'Offer not found' });
    }

    if (typeof title === 'string') offer.title = title;
    if (typeof description === 'string') offer.description = description;
    if (typeof active === 'boolean') offer.active = active;

    await offer.save();
    const plain = { ...offer.toObject() };
    delete plain._id;
    delete plain.__v;
    await broadcastOffersUpdate(await getActiveOffersForApi());
    res.json(plain);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('/api/kitchen/orders', async (req, res) => {
  try {
    const orders = await Order.find().sort({ createdAt: 1 }).lean();
    res.json(
      orders.map((o) => {
        const { _id, __v, ...rest } = o;
        return rest;
      })
    );
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.patch('/api/kitchen/orders/:id/status', async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    if (!['Pending', 'In-Preparation', 'Ready'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const order = await Order.findOne({ id });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    order.status = status;
    await order.save();
    const plain = { ...order.toObject() };
    delete plain._id;
    delete plain.__v;
    await broadcastOrderUpdate(plain);
    res.json(plain);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.patch('/api/kitchen/menu/:id/out-of-stock', async (req, res) => {
  try {
    const { id } = req.params;
    const item = await MenuItem.findOne({ id });
    if (!item) {
      return res.status(404).json({ error: 'Menu item not found' });
    }

    item.inStock = false;
    item.quantity = 0;
    await item.save();
    const plain = await menuDocToClientDoc(item);
    broadcastInventoryUpdate(plain);
    res.json(plain);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Server error' });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = Number(process.env.PORT) || 3000;
// 0.0.0.0 is required on most cloud hosts so the container accepts external traffic
const HOST = process.env.HOST || '0.0.0.0';

async function main() {
  await connectMongo();
  await ensureCountersIfNeeded();
  await seedIfEmpty();
  server.listen(PORT, HOST, () => {
    const where = HOST === '0.0.0.0' ? 'all interfaces' : HOST;
    console.log(`Smart Café server listening on port ${PORT} (${where})`);
  });
}

main().catch((err) => {
  console.error(err);
  if (
    err.name === 'MongooseServerSelectionError' ||
    String(err.message || '').includes('ECONNREFUSED')
  ) {
    console.error(
      '\n---\nMongoDB is not running or not reachable.\n' +
        'The site will not start until the database connects.\n' +
        '• Local: install/start MongoDB on port 27017, or\n' +
        '• Cloud: create a free cluster at https://www.mongodb.com/cloud/atlas then put the connection string in a `.env` file:\n' +
        '    MONGODB_URI=mongodb+srv://USER:PASS@cluster.../smart-cafe\n' +
        '  (Network Access: allow 0.0.0.0/0 for hosting.)\n' +
        'Then run: npm start\n---\n'
    );
  }
  process.exit(1);
});
