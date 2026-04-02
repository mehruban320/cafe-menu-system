(() => {
  let adminToken = null;
  const socket = io();

  const loginCard = document.getElementById('login-card');
  const dashboard = document.getElementById('admin-dashboard');
  const loginForm = document.getElementById('admin-login-form');
  const loginPassword = document.getElementById('admin-password');
  const loginError = document.getElementById('admin-login-error');

  const menuListEl = document.getElementById('admin-menu-list');
  const ordersListEl = document.getElementById('admin-orders-list');
  const revenueEl = document.getElementById('admin-revenue');

  const offerForm = document.getElementById('offer-form');
  const offerTitle = document.getElementById('offer-title');
  const offerDescription = document.getElementById('offer-description');
  const offerActive = document.getElementById('offer-active');
  const offerStatus = document.getElementById('offer-status');

  // Improve text visibility in dark / light inputs without changing classes
  (function ensureReadableInputText() {
    // Strong override via injected stylesheet so browser definitely applies it
    try {
      const styleTag = document.createElement('style');
      styleTag.textContent =
        '#admin-password { color: #000000 !important; caret-color: #000000 !important; }';
      document.head.appendChild(styleTag);
    } catch (e) {
      // ignore
    }

    if (loginPassword) {
      // Black text for maximum visibility as requested
      loginPassword.style.color = '#000000';
      loginPassword.style.caretColor = '#000000';
    }
    if (offerTitle) {
      // Espresso 900 for light latte background
      offerTitle.style.color = '#23120c';
    }
    if (offerDescription) {
      offerDescription.style.color = '#23120c';
    }
  })();

  function formatCurrency(value) {
    return `₹${value.toFixed(2)}`;
  }

  function setRevenue(value) {
    revenueEl.textContent = formatCurrency(value);
  }

  async function adminFetch(url, options = {}) {
    const headers = options.headers || {};
    if (adminToken) {
      headers['x-admin-token'] = adminToken;
    }
    return fetch(url, { ...options, headers });
  }

  function renderMenu(menu) {
    menuListEl.innerHTML = '';
    menu.forEach((item) => {
      const row = document.createElement('div');
      row.className =
        'rounded-2xl bg-black/25 border border-white/20 p-3 flex flex-col gap-2';

      const top = document.createElement('div');
      top.className = 'flex items-center justify-between gap-2';
      const ordersBadge =
        typeof item.ordersCount === 'number' && item.ordersCount >= 5
          ? `<span class="text-[10px] text-cream-100/80 ml-1">Trending</span>`
          : '';
      top.innerHTML = `
        <div class="min-w-0">
          <p class="text-xs font-semibold truncate">${item.name}${ordersBadge}</p>
          <p class="text-[11px] text-cream-100/70 truncate">${item.category}</p>
        </div>
        <span class="text-[11px] px-2 py-0.5 rounded-full ${
          item.inStock
            ? 'bg-emerald-400/15 text-emerald-100 border border-emerald-300/40'
            : 'bg-rose-400/15 text-rose-100 border border-rose-300/40'
        }">
          ${item.inStock ? 'In Stock' : 'Out of Stock'}
        </span>
      `;

      const controls = document.createElement('div');
      controls.className =
        'grid grid-cols-3 gap-2 text-[11px] items-center mt-1';

      const priceInput = document.createElement('input');
      priceInput.type = 'number';
      priceInput.step = '0.1';
      priceInput.value = item.price;
      priceInput.className =
        'w-full rounded-xl bg-white/5 border border-white/20 px-2 py-1 outline-none focus:ring-1 focus:ring-sunset-500';

      const qtyInput = document.createElement('input');
      qtyInput.type = 'number';
      qtyInput.value = item.quantity;
      qtyInput.className =
        'w-full rounded-xl bg-white/5 border border-white/20 px-2 py-1 outline-none focus:ring-1 focus:ring-sunset-500';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.className =
        'w-full rounded-xl px-2 py-1 border border-white/20 bg-white/10 hover:bg-white/20 transition';
      toggleBtn.textContent = item.inStock ? 'Mark Out' : 'Mark In';

      controls.append(
        wrapLabel('Price', priceInput),
        wrapLabel('Qty', qtyInput),
        toggleBtn
      );

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';
      saveBtn.className =
        'mt-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-gradient-to-r from-sunset-600 via-sunset-500 to-rose-500 text-[11px] font-semibold text-slate-900 shadow-glass hover:brightness-110 active:scale-[0.99] transition';
      saveBtn.textContent = 'Save Changes';

      toggleBtn.addEventListener('click', async () => {
        const inStock = !item.inStock;
        await updateMenuItem(item.id, {
          inStock,
          quantity: inStock ? Number(qtyInput.value) || 0 : 0
        });
      });

      saveBtn.addEventListener('click', async () => {
        await updateMenuItem(item.id, {
          price: Number(priceInput.value),
          quantity: Number(qtyInput.value),
          inStock: item.inStock
        });
      });

      row.append(top, controls, saveBtn);
      menuListEl.appendChild(row);
    });
  }

  function wrapLabel(label, inputEl) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = `<p class="text-[10px] text-cream-100/70 mb-0.5">${label}</p>`;
    wrapper.appendChild(inputEl);
    return wrapper;
  }

  function renderOrders(orders) {
    ordersListEl.innerHTML = '';
    if (!orders.length) {
      const p = document.createElement('p');
      p.className = 'text-xs text-cream-100/70';
      p.textContent = 'No orders yet. They will appear here live.';
      ordersListEl.appendChild(p);
      return;
    }
    orders
      .slice()
      .reverse()
      .forEach((order) => {
        const card = document.createElement('div');
        card.className =
          'rounded-2xl bg-white/5 border border-white/20 px-3 py-2.5 space-y-1.5';

        const header = document.createElement('div');
        header.className = 'flex items-center justify-between text-[11px]';
        header.innerHTML = `
          <div>
            <p class="font-semibold">Order ${order.id}</p>
            <p class="text-cream-100/70">Table ${order.table}</p>
          </div>
          <div class="text-right">
            <p class="font-semibold">${formatCurrency(order.total)}</p>
            <p class="text-cream-100/70">${order.status}</p>
          </div>
        `;

        const itemsList = document.createElement('div');
        itemsList.className =
          'mt-1 border-t border-white/10 pt-1.5 space-y-0.5 text-[11px] text-cream-100/80 max-h-24 overflow-y-auto';
        order.items.forEach((it) => {
          const row = document.createElement('div');
          row.className = 'flex items-center justify-between gap-2';
          row.innerHTML = `
            <span class="truncate">${it.quantity} × ${it.name}</span>
            <span>${formatCurrency(it.lineTotal)}</span>
          `;
          itemsList.appendChild(row);
        });

        card.append(header, itemsList);
        ordersListEl.appendChild(card);
      });
  }

  async function updateMenuItem(id, payload) {
    try {
      const res = await adminFetch(`/api/admin/menu/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        throw new Error('Failed to update menu item');
      }
    } catch (e) {
      console.error(e);
      alert('Unable to update menu item.');
    }
  }

  async function loadDashboard() {
    socket.emit('joinPortal', 'admin');
    try {
      const [menuRes, ordersRes] = await Promise.all([
        adminFetch('/api/menu'),
        adminFetch('/api/admin/orders')
      ]);
      const menu = await menuRes.json();
      const ordersData = await ordersRes.json();
      renderMenu(menu);
      renderOrders(ordersData.orders || []);
      setRevenue(ordersData.revenue || 0);
    } catch (e) {
      console.error(e);
    }
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.classList.add('hidden');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ password: loginPassword.value })
      });
      if (!res.ok) {
        throw new Error('Invalid credentials');
      }
      const data = await res.json();
      adminToken = data.token;
      loginCard.classList.add('hidden');
      dashboard.classList.remove('hidden');
      await loadDashboard();
    } catch (err) {
      loginError.textContent = 'Incorrect password. Try "admin123".';
      loginError.classList.remove('hidden');
    }
  });

  // Offer form
  offerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!adminToken) return;
    offerStatus.textContent = 'Saving...';
    try {
      const res = await adminFetch('/api/admin/offers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          title: offerTitle.value,
          description: offerDescription.value,
          active: offerActive.value === 'true'
        })
      });
      if (!res.ok) throw new Error('Failed to save offer');
      offerStatus.textContent = 'Offer saved & broadcasted.';
      offerTitle.value = '';
      offerDescription.value = '';
    } catch (e) {
      console.error(e);
      offerStatus.textContent = 'Unable to save offer.';
    } finally {
      setTimeout(() => {
        offerStatus.textContent = '';
      }, 2500);
    }
  });

  // Live sockets
  socket.on('order:new', async () => {
    if (!adminToken) return;
    try {
      const res = await adminFetch('/api/admin/orders');
      const data = await res.json();
      renderOrders(data.orders || []);
      setRevenue(data.revenue || 0);
    } catch (e) {
      console.error(e);
    }
  });

  socket.on('order:update', async () => {
    if (!adminToken) return;
    try {
      const res = await adminFetch('/api/admin/orders');
      const data = await res.json();
      renderOrders(data.orders || []);
      setRevenue(data.revenue || 0);
    } catch (e) {
      console.error(e);
    }
  });

  socket.on('inventory:update', async () => {
    if (!adminToken) return;
    try {
      const menuRes = await adminFetch('/api/menu');
      const menu = await menuRes.json();
      renderMenu(menu);
    } catch (e) {
      console.error(e);
    }
  });

  // Receive full menu updates pushed from the server
  socket.on('menu-update', (menu) => {
    if (!adminToken || !Array.isArray(menu)) return;
    renderMenu(menu);
  });

  // Receive customer feedback submissions
  socket.on('feedback:new', (entry) => {
    if (!adminToken || !entry) return;
    console.log('New customer feedback:', entry);
  });

  socket.on('support-message:new', (entry) => {
    if (!adminToken || !entry) return;
    console.log('New customer message:', entry);
    try {
      alert(
        `Customer message${entry.table ? ` (Table ${entry.table})` : ''}:\n\n${entry.message}`
      );
    } catch (e) {
      // ignore
    }
  });
})();

