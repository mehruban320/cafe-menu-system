(() => {
  const socket = io();
  socket.emit('joinPortal', 'kitchen');

  const ordersEl = document.getElementById('kitchen-orders');
  const inventoryEl = document.getElementById('kitchen-inventory');

  let orders = [];
  let menu = [];

  function formatCurrency(value) {
    return `₹${value.toFixed(2)}`;
  }

  function renderOrders() {
    ordersEl.innerHTML = '';
    if (!orders.length) {
      const p = document.createElement('p');
      p.className = 'text-xs text-cream-100/70';
      p.textContent = 'No active tickets. New orders will appear here instantly.';
      ordersEl.appendChild(p);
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
            <p class="font-semibold">
              <span class="inline-flex items-center px-2 py-0.5 rounded-full bg-espresso-900/80 border border-latte-200/40 text-[11px] text-latte-100">
                TABLE ${String(order.table || order.tableNumber).padStart(2, '0')}
              </span>
            </p>
            <p class="text-cream-100/70">Order ${order.id}</p>
          </div>
          <div class="text-right">
            <p class="font-semibold">${order.status}</p>
            <p class="text-cream-100/70">${formatCurrency(order.total)}</p>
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

        const statusBtn = document.createElement('button');
        statusBtn.type = 'button';
        statusBtn.className =
          'mt-2 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-gradient-to-r from-sunset-600 via-sunset-500 to-rose-500 text-[11px] font-semibold text-slate-900 shadow-glass hover:brightness-110 active:scale-[0.99] transition';
        // New orders start as Pending → first action is "Mark In-Preparation"
        const isPending = order.status === 'Pending';
        const isInPrep = order.status === 'In-Preparation';
        statusBtn.textContent = isPending
          ? 'Mark In-Preparation'
          : isInPrep
          ? 'Mark Ready'
          : 'Mark In-Preparation';

        statusBtn.addEventListener('click', async () => {
          const nextStatus = isPending
            ? 'In-Preparation'
            : isInPrep
            ? 'Ready'
            : 'In-Preparation';
          try {
            const res = await fetch(`/api/kitchen/orders/${order.id}/status`, {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({ status: nextStatus })
            });
            if (!res.ok) throw new Error('Failed to update status');

            // After successful update via API, notify all clients in real-time
            socket.emit('status-update', {
              orderId: order.id,
              status: nextStatus
            });
          } catch (e) {
            console.error(e);
            alert('Unable to update order status.');
          }
        });

        card.append(header, itemsList, statusBtn);
        ordersEl.appendChild(card);
      });
  }

  function renderInventory() {
    inventoryEl.innerHTML = '';
    menu.forEach((item) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className =
        'shrink-0 rounded-full border px-3 py-1 flex items-center gap-1.5 ' +
        (item.inStock
          ? 'border-emerald-300/50 bg-emerald-400/10 text-emerald-50'
          : 'border-rose-300/50 bg-rose-400/10 text-rose-50');
      chip.innerHTML = `
        <span class="w-1.5 h-1.5 rounded-full ${
          item.inStock ? 'bg-emerald-300' : 'bg-rose-300'
        }"></span>
        <span class="truncate max-w-[120px]">${item.name}</span>
      `;
      chip.addEventListener('click', async () => {
        if (!item.inStock) return;
        if (
          !confirm(
            `Mark "${item.name}" as out of stock? This will hide it from guests.`
          )
        ) {
          return;
        }
        try {
          const res = await fetch(
            `/api/kitchen/menu/${encodeURIComponent(item.id)}/out-of-stock`,
            { method: 'PATCH' }
          );
          if (!res.ok) throw new Error('Failed');
        } catch (e) {
          console.error(e);
          alert('Unable to update inventory.');
        }
      });
      inventoryEl.appendChild(chip);
    });
  }

  async function loadInitial() {
    try {
      const [ordersRes, menuRes] = await Promise.all([
        fetch('/api/kitchen/orders'),
        fetch('/api/menu')
      ]);
      orders = await ordersRes.json();
      menu = await menuRes.json();
      renderOrders();
      renderInventory();
    } catch (e) {
      console.error(e);
    }
  }

  // Live socket events
  socket.on('order:new', (order) => {
    orders.push(order);
    renderOrders();
  });

  socket.on('order:update', (order) => {
    const idx = orders.findIndex((o) => o.id === order.id);
    if (idx !== -1) {
      orders[idx] = order;
      renderOrders();
    }
  });

  socket.on('inventory:update', (item) => {
    const idx = menu.findIndex((m) => m.id === item.id);
    if (idx !== -1) {
      menu[idx] = { ...menu[idx], ...item };
      renderInventory();
    }
  });

  socket.on('support-message:new', (entry) => {
    if (!entry) return;
    console.log('New customer message:', entry);
    try {
      alert(
        `Customer needs help${entry.table ? ` (Table ${entry.table})` : ''}:\n\n${entry.message}`
      );
    } catch (e) {
      // ignore
    }
  });

  loadInitial();
})();

