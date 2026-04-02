(() => {
  const socket = io();
  socket.emit('joinPortal', 'customer');

  const menuContainer = document.getElementById('menu-container');
  const offersList = document.getElementById('offers-list');
  const tableNumberSpan = document.getElementById('table-number');
  const crowdStatusEl = document.getElementById('crowd-status-badge');
  const tableInput = document.getElementById('table-input');
  const smartBar = document.getElementById('menu-smart-bar');

  const cartItemsEl = document.getElementById('cart-items');
  const cartEmptyEl = document.getElementById('cart-empty');
  const totalAmountEl = document.getElementById('cart-total');
  const totalCaloriesEl = document.getElementById('cart-calories');
  const totalProteinEl = document.getElementById('cart-protein');
  const clearCartBtn = document.getElementById('clear-cart');
  const confirmOrderBtn = document.getElementById('confirm-order');

  const receiptEl = document.getElementById('receipt');
  const receiptIdEl = document.getElementById('receipt-id');
  const receiptTableEl = document.getElementById('receipt-table');
  const receiptItemsEl = document.getElementById('receipt-items');
  const receiptTotalEl = document.getElementById('receipt-total');

  // Feedback can be sent anytime after eating (stored per last receipt)
  const FEEDBACK_LAST_ORDER_KEY = 'smart-cafe:last-receipt';

  const cart = {};
  let menuItems = [];
  let activityFeed = [];

  function getTableFromQuery() {
    const params = new URLSearchParams(window.location.search);
    const table = params.get('table') || 'Auto';
    tableNumberSpan.textContent = table;
    return table;
  }

  const currentTable = getTableFromQuery();
  if (tableInput && currentTable !== 'Auto') {
    tableInput.value = currentTable;
  }

  // Ensure "Menu" heading is readable on light background without changing classes
  (function ensureMenuHeadingContrast() {
    try {
      const headings = document.querySelectorAll('h2');
      headings.forEach((h) => {
        const text = (h.textContent || '').trim();
        if (text === 'Menu') {
          // Espresso 900 for strong contrast on latte background
          h.style.color = '#23120c';
        }
      });
    } catch (e) {
      // ignore
    }
  })();

  // --- Personalisation helpers ---
  function getStorageKeyForTable(table) {
    return `smart-cafe:last-order:${table}`;
  }

  function saveLastOrder(table, orderSummary) {
    try {
      const key = getStorageKeyForTable(table);
      localStorage.setItem(key, JSON.stringify(orderSummary));
    } catch (e) {
      // ignore storage errors
    }
  }

  function loadLastOrder(table) {
    try {
      const key = getStorageKeyForTable(table);
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function saveLastReceipt(order) {
    try {
      localStorage.setItem(
        FEEDBACK_LAST_ORDER_KEY,
        JSON.stringify({
          orderId: order.id,
          table: order.table,
          createdAt: order.createdAt
        })
      );
    } catch (e) {
      // ignore
    }
  }

  function loadLastReceipt() {
    try {
      const raw = localStorage.getItem(FEEDBACK_LAST_ORDER_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function openFeedbackPrompt() {
    const receipt = loadLastReceipt();
    const orderId =
      (receipt && receipt.orderId) ||
      (receiptIdEl && receiptIdEl.textContent) ||
      '';
    const table =
      (receipt && receipt.table) || (receiptTableEl && receiptTableEl.textContent) || '';

    if (!orderId) {
      alert('No recent order found to rate yet.');
      return;
    }

    let resolvedTable = table;
    if (!resolvedTable) {
      resolvedTable =
        (tableInput && tableInput.value.trim()) ||
        currentTable ||
        prompt('Enter your table number:', '') ||
        '';
    }

    const ratingRaw = prompt(`Rate your order ${orderId} (1-5):`, '5');
    if (ratingRaw === null) return;
    const rating = Number(ratingRaw);
    const message = prompt('Any feedback for the cafe? (optional)', '') || '';

    socket.emit('submit-feedback', {
      orderId,
      table: resolvedTable,
      rating: Number.isFinite(rating) ? rating : 0,
      message
    });

    alert('Thank you! Your feedback has been sent.');
  }

  // Allow feedback anytime: double-click receipt OR press Ctrl+Shift+F
  if (receiptEl) {
    receiptEl.addEventListener('dblclick', () => openFeedbackPrompt());

    // Mobile-friendly: long-press receipt to rate
    let pressTimer = null;
    receiptEl.addEventListener(
      'touchstart',
      () => {
        pressTimer = window.setTimeout(() => {
          openFeedbackPrompt();
        }, 650);
      },
      { passive: true }
    );
    receiptEl.addEventListener(
      'touchend',
      () => {
        if (pressTimer) window.clearTimeout(pressTimer);
        pressTimer = null;
      },
      { passive: true }
    );
    receiptEl.addEventListener(
      'touchmove',
      () => {
        if (pressTimer) window.clearTimeout(pressTimer);
        pressTimer = null;
      },
      { passive: true }
    );
  }
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'F' || e.key === 'f')) {
      e.preventDefault();
      openFeedbackPrompt();
    }
  });

  // --- Help / Experience message box (JS-injected, no Tailwind/class edits) ---
  (function mountSupportBox() {
    try {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = 'Help / Feedback';
      btn.setAttribute('aria-label', 'Open help and feedback box');
      btn.style.position = 'fixed';
      btn.style.right = '16px';
      btn.style.bottom = '16px';
      btn.style.zIndex = '9999';
      btn.style.padding = '10px 12px';
      btn.style.borderRadius = '999px';
      btn.style.border = '1px solid rgba(230, 208, 180, 0.45)'; // latte-200-ish
      btn.style.background = 'rgba(35, 18, 12, 0.85)'; // espresso-800-ish
      btn.style.color = '#f9f0e4'; // latte-50
      btn.style.backdropFilter = 'blur(12px)';
      btn.style.fontSize = '14px';
      btn.style.cursor = 'pointer';

      const panel = document.createElement('div');
      panel.style.position = 'fixed';
      panel.style.right = '16px';
      panel.style.bottom = '60px';
      panel.style.zIndex = '9999';
      panel.style.width = 'min(360px, calc(100vw - 32px))';
      panel.style.background = 'rgba(249, 240, 228, 0.96)'; // latte surface
      panel.style.border = '1px solid rgba(230, 208, 180, 0.75)';
      panel.style.borderRadius = '18px';
      panel.style.boxShadow = '0 24px 60px rgba(0,0,0,0.45)';
      panel.style.padding = '12px';
      panel.style.display = 'none';
      panel.style.color = '#23120c'; // espresso-800

      const title = document.createElement('div');
      title.textContent = 'Message the Café';
      title.style.fontWeight = '600';
      title.style.fontSize = '14px';
      title.style.marginBottom = '6px';

      const hint = document.createElement('div');
      hint.textContent =
        'Share good/bad experience, or ask for help (kitchen/admin will receive it).';
      hint.style.fontSize = '12px';
      hint.style.opacity = '0.8';
      hint.style.marginBottom = '8px';

      const tableRow = document.createElement('div');
      tableRow.style.display = 'flex';
      tableRow.style.alignItems = 'center';
      tableRow.style.justifyContent = 'space-between';
      tableRow.style.gap = '8px';
      tableRow.style.marginBottom = '8px';

      const tableLabel = document.createElement('div');
      tableLabel.textContent = 'Table Number';
      tableLabel.style.fontSize = '12px';
      tableLabel.style.opacity = '0.85';

      const tableField = document.createElement('input');
      tableField.type = 'text';
      tableField.placeholder = 'e.g. 05';
      tableField.style.width = '110px';
      tableField.style.borderRadius = '999px';
      tableField.style.border = '1px solid rgba(45, 25, 15, 0.25)';
      tableField.style.padding = '8px 10px';
      tableField.style.fontSize = '14px';
      tableField.style.outline = 'none';
      tableField.style.textAlign = 'center';

      const textarea = document.createElement('textarea');
      textarea.rows = 3;
      textarea.placeholder = 'Type your message…';
      textarea.style.width = '100%';
      textarea.style.resize = 'none';
      textarea.style.borderRadius = '12px';
      textarea.style.border = '1px solid rgba(45, 25, 15, 0.25)';
      textarea.style.padding = '10px';
      textarea.style.fontSize = '14px';
      textarea.style.outline = 'none';

      const actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.gap = '8px';
      actions.style.justifyContent = 'flex-end';
      actions.style.marginTop = '10px';

      const rate = document.createElement('button');
      rate.type = 'button';
      rate.textContent = 'Rate Food';
      rate.style.padding = '8px 10px';
      rate.style.borderRadius = '12px';
      rate.style.border = '1px solid rgba(35, 18, 12, 0.25)';
      rate.style.background = 'rgba(35, 18, 12, 0.06)';
      rate.style.cursor = 'pointer';

      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.textContent = 'Close';
      cancel.style.padding = '8px 10px';
      cancel.style.borderRadius = '12px';
      cancel.style.border = '1px solid rgba(35, 18, 12, 0.25)';
      cancel.style.background = 'transparent';
      cancel.style.cursor = 'pointer';

      const send = document.createElement('button');
      send.type = 'button';
      send.textContent = 'Send';
      send.style.padding = '8px 12px';
      send.style.borderRadius = '12px';
      send.style.border = '1px solid rgba(197, 138, 75, 0.55)'; // accent-ish
      send.style.background = 'rgba(197, 138, 75, 0.25)';
      send.style.cursor = 'pointer';
      send.style.fontWeight = '600';

      function getSupportContext() {
        const receipt = loadLastReceipt();
        const orderId =
          (receipt && receipt.orderId) ||
          (receiptIdEl && receiptIdEl.textContent) ||
          '';
        const table =
          tableField.value.trim() ||
          (receipt && receipt.table) ||
          (receiptTableEl && receiptTableEl.textContent) ||
          (tableInput && tableInput.value.trim()) ||
          currentTable ||
          '';
        return { orderId, table };
      }

      send.addEventListener('click', () => {
        const msg = textarea.value.trim();
        if (!msg) {
          alert('Please type a message first.');
          return;
        }
        const ctx = getSupportContext();
        socket.emit('support-message', {
          message: msg,
          orderId: ctx.orderId,
          table: ctx.table
        });
        textarea.value = '';
        panel.style.display = 'none';
        alert('Message sent to the café. Thank you!');
      });

      cancel.addEventListener('click', () => {
        panel.style.display = 'none';
      });

      rate.addEventListener('click', () => {
        panel.style.display = 'none';
        openFeedbackPrompt();
      });

      btn.addEventListener('click', () => {
        panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
        if (panel.style.display === 'block') textarea.focus();
      });

      actions.append(rate, cancel, send);
      tableRow.append(tableLabel, tableField);
      panel.append(title, hint, tableRow, textarea, actions);
      document.body.append(panel, btn);

      // Prefill table number when we can
      const prefillTable =
        (tableInput && tableInput.value.trim()) ||
        currentTable ||
        (receiptTableEl && receiptTableEl.textContent) ||
        '';
      if (prefillTable) tableField.value = prefillTable;

      // Keyboard shortcut: Ctrl+Shift+H opens the help box
      window.addEventListener('keydown', (e) => {
        if (e.ctrlKey && e.shiftKey && (e.key === 'H' || e.key === 'h')) {
          e.preventDefault();
          btn.click();
        }
      });
    } catch (e) {
      // ignore mount failures
    }
  })();

  function formatCurrency(value) {
    return `₹${value.toFixed(2)}`;
  }

  function renderOffers(offers) {
    offersList.innerHTML = '';
    if (!offers.length) {
      const empty = document.createElement('p');
      empty.className = 'text-xs text-cream-100/70';
      empty.textContent = 'No active offers at the moment.';
      offersList.appendChild(empty);
      return;
    }
    offers.forEach((offer) => {
      const chip = document.createElement('div');
      chip.className =
        'shrink-0 rounded-2xl bg-black/30 border border-white/25 px-3 py-2 text-xs text-cream-50 backdrop-blur-xl shadow-glass hover:bg-black/40 transition duration-200';
      chip.innerHTML = `<p class="font-semibold">${offer.title}</p><p class="text-[11px] text-cream-100/80">${offer.description}</p>`;
      offersList.appendChild(chip);
    });
  }

  function groupByCategory(items) {
    const map = new Map();
    items.forEach((item) => {
      if (!item.inStock) return;
      if (!map.has(item.category)) {
        map.set(item.category, []);
      }
      map.get(item.category).push(item);
    });
    return map;
  }

  function renderMenu() {
    menuContainer.innerHTML = '';
    const grouped = groupByCategory(menuItems);
    const orderedCategories = [
      'Starters',
      'Main Course',
      'Rice',
      'Snacks',
      'Beverages',
      'Desserts',
      'Fresh Juices',
      'Shakes',
      'Korean',
      'Chinese',
      'Kerala Traditional',
      'Indian Traditional'
    ];

    orderedCategories.forEach((category) => {
      const items = grouped.get(category);
      if (!items || !items.length) return;

      const section = document.createElement('section');
      section.className = 'space-y-2';

      const header = document.createElement('div');
      header.className =
        'flex items-center justify-between sticky top-0 z-10 bg-gradient-to-r from-black/60 via-black/40 to-black/0 -mx-4 px-4 py-1.5 rounded-xl backdrop-blur-sm';
      header.innerHTML = `<h3 class="text-xs sm:text-sm font-semibold tracking-wide uppercase text-cream-100/80">${category}</h3>`;
      section.appendChild(header);

      items.forEach((item) => {
        const row = document.createElement('div');
        row.className =
          'rounded-3xl bg-latte-50/90 border border-latte-200/80 p-3 flex items-center justify-between gap-3 hover:bg-latte-100 transition duration-200';

        const info = document.createElement('div');
        info.className = 'flex-1 min-w-0 flex items-start gap-3';

        const illustration = document.createElement('div');
        illustration.className =
          'shrink-0 w-10 h-10 rounded-full bg-gradient-to-br from-latte-100 via-latte-200 to-accent-500/60 border border-latte-200/80 flex items-center justify-center text-lg';
        const iconMap = {
          Waffle: '🧇',
          Cake: '🍰',
          Pancake: '🥞',
          Cookies: '🍪',
          Cappuccino: '☕',
          Espresso: '🥤',
          Latte: '🥛',
          Americano: '☕',
          Frappe: '🍹'
        };
        const icon = iconMap[item.name] || '☕';
        illustration.textContent = icon;

        const textWrap = document.createElement('div');
        textWrap.className = 'min-w-0';
        textWrap.innerHTML = `
          <p class="text-sm font-semibold text-espresso-900 truncate">${item.name}</p>
          <p class="text-[11px] text-espresso-900/80 font-semibold">${formatCurrency(
            item.price
          )}</p>
          <p class="text-[11px] text-espresso-700/80 line-clamp-2">${item.description}</p>
          <div class="mt-1 flex items-center gap-2 text-[11px] text-espresso-700/70">
            <span>${item.calories} kcal</span>
            <span class="w-1 h-1 rounded-full bg-espresso-700/40"></span>
            <span>${item.protein} g protein</span>
          </div>
        `;

        info.append(illustration, textWrap);

        const controls = document.createElement('div');
        controls.className =
          'flex flex-col items-end justify-between gap-1 text-xs';
        const price = document.createElement('div');
        price.className =
          'px-2 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-semibold';
        price.textContent = formatCurrency(item.price);

        const qtyControls = document.createElement('div');
        qtyControls.className =
          'flex items-center gap-1 mt-1 bg-white/10 border border-white/25 rounded-full px-1 py-0.5';
        const minus = document.createElement('button');
        minus.type = 'button';
        minus.className =
          'w-6 h-6 rounded-full bg-black/40 text-cream-50 flex items-center justify-center text-sm disabled:opacity-30';
        minus.textContent = '−';

        const qty = document.createElement('span');
        qty.className = 'w-5 text-center text-[11px]';
        qty.textContent = cart[item.id]?.quantity || 0;

        const plus = document.createElement('button');
        plus.type = 'button';
        plus.className =
          'w-6 h-6 rounded-full bg-sunset-600 text-slate-900 flex items-center justify-center text-sm shadow-glass';
        plus.textContent = '+';

        minus.addEventListener('click', () => {
          const current = cart[item.id]?.quantity || 0;
          if (current <= 0) return;
          cart[item.id].quantity = current - 1;
          if (cart[item.id].quantity === 0) delete cart[item.id];
          qty.textContent = cart[item.id]?.quantity || 0;
          updateCart();
        });

        plus.addEventListener('click', () => {
          const current = cart[item.id]?.quantity || 0;
          cart[item.id] = {
            ...item,
            quantity: current + 1
          };
          qty.textContent = cart[item.id].quantity;
          updateCart();
        });

        qtyControls.append(minus, qty, plus);
        controls.append(price, qtyControls);

        row.append(info, controls);
        section.appendChild(row);
      });

      menuContainer.appendChild(section);
    });
  }

  function renderSmartBar() {
    if (!smartBar) return;

    const tableLabel = tableInput && tableInput.value.trim()
      ? tableInput.value.trim()
      : currentTable;

    const lastOrder = tableLabel && tableLabel !== 'Auto'
      ? loadLastOrder(tableLabel)
      : null;

    const filtersHtml = `
      <div class="flex flex-wrap items-center gap-2 mb-2 text-xs sm:text-[11px] text-espresso-700/80">
        <span>Explore:</span>
        <button type="button" data-filter="highProtein">High Protein</button>
        <button type="button" data-filter="lowCal">Under 500 kcal</button>
        <button type="button" data-filter="vegetarian">Vegetarian</button>
        <button type="button" data-filter="clear">Clear</button>
      </div>
    `;

    const personalHtml = lastOrder
      ? `<div class="mb-1 text-xs sm:text-[11px] text-espresso-700/80">
           <span>Your usual at this table:</span>
           <span class="font-semibold">${lastOrder.summary}</span>
         </div>`
      : '';

    const activityHtml =
      activityFeed.length > 0
        ? `<div class="text-[11px] text-espresso-700/80">
             <span>Now in the café: </span>
             <span>${activityFeed.join(' • ')}</span>
           </div>`
        : '';

    smartBar.innerHTML = filtersHtml + personalHtml + activityHtml;

    // Wire filter buttons
    const buttons = smartBar.querySelectorAll('button[data-filter]');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const filter = btn.getAttribute('data-filter');
        applyFilter(filter);
      });
    });
  }

  let activeFilter = null;

  function applyFilter(filter) {
    if (filter === 'clear') {
      activeFilter = null;
      renderMenu();
      return;
    }
    activeFilter = filter;
    const filtered =
      filter === 'lowCal'
        ? menuItems.filter((item) => item.calories <= 500)
        : menuItems.filter(
            (item) => Array.isArray(item.tags) && item.tags.includes(filter)
          );

    menuContainer.innerHTML = '';
    const grouped = groupByCategory(filtered);
    const orderedCategories = [
      'Starters',
      'Main Course',
      'Rice',
      'Snacks',
      'Beverages',
      'Desserts',
      'Fresh Juices',
      'Shakes',
      'Korean',
      'Chinese',
      'Kerala Traditional',
      'Indian Traditional'
    ];

    orderedCategories.forEach((category) => {
      const items = grouped.get(category);
      if (!items || !items.length) return;

      const section = document.createElement('section');
      section.className = 'space-y-2';

      const header = document.createElement('div');
      header.className =
        'flex items-center justify-between sticky top-0 z-10 bg-gradient-to-r from-black/60 via-black/40 to-black/0 -mx-4 px-4 py-1.5 rounded-xl backdrop-blur-sm';
      header.innerHTML = `<h3 class="text-xs sm:text-sm font-semibold tracking-wide uppercase text-cream-100/80">${category}</h3>`;
      section.appendChild(header);

      items.forEach((item) => {
        const row = document.createElement('div');
        row.className =
          'rounded-3xl bg-latte-50/90 border border-latte-200/80 p-3 flex items-center justify-between gap-3 hover:bg-latte-100 transition duration-200';

        const info = document.createElement('div');
        info.className = 'flex-1 min-w-0 flex items-start gap-3';

        const illustration = document.createElement('div');
        illustration.className =
          'shrink-0 w-10 h-10 rounded-full bg-gradient-to-br from-latte-100 via-latte-200 to-accent-500/60 border border-latte-200/80 flex items-center justify-center text-lg';
        const iconMap = {
          Waffle: '🧇',
          Cake: '🍰',
          Pancake: '🥞',
          Cookies: '🍪',
          Cappuccino: '☕',
          Espresso: '🥤',
          Latte: '🥛',
          Americano: '☕',
          Frappe: '🍹'
        };
        const icon = iconMap[item.name] || '☕';
        illustration.textContent = icon;

        const textWrap = document.createElement('div');
        textWrap.className = 'min-w-0';
        const tagsText = Array.isArray(item.tags)
          ? item.tags.join(', ')
          : '';
        const storySnippet = item.story
          ? `<span class="text-[11px] text-espresso-700/70">Story</span>`
          : '';
        textWrap.innerHTML = `
          <p class="text-sm font-semibold text-espresso-900 truncate">${item.name}</p>
          <p class="text-[11px] text-espresso-900/80 font-semibold">${formatCurrency(
            item.price
          )}</p>
          <p class="text-[11px] text-espresso-700/80 line-clamp-2">${item.description}</p>
          <div class="mt-1 flex items-center gap-2 text-[11px] text-espresso-700/70">
            <span>${item.calories} kcal</span>
            <span class="w-1 h-1 rounded-full bg-espresso-700/40"></span>
            <span>${item.protein} g protein</span>
            ${tagsText ? `<span>• ${tagsText}</span>` : ''}
            ${storySnippet}
          </div>
        `;

        info.append(illustration, textWrap);

        const controls = document.createElement('div');
        controls.className =
          'flex flex-col items-end justify-between gap-1 text-xs';
        const price = document.createElement('div');
        price.className =
          'px-2 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-semibold';
        price.textContent = formatCurrency(item.price);

        const qtyControls = document.createElement('div');
        qtyControls.className =
          'flex items-center gap-1 mt-1 bg-white/10 border border-white/25 rounded-full px-1 py-0.5';
        const minus = document.createElement('button');
        minus.type = 'button';
        minus.className =
          'w-6 h-6 rounded-full bg-black/40 text-cream-50 flex items-center justify-center text-sm disabled:opacity-30';
        minus.textContent = '−';

        const qty = document.createElement('span');
        qty.className = 'w-5 text-center text-[11px]';
        qty.textContent = cart[item.id]?.quantity || 0;

        const plus = document.createElement('button');
        plus.type = 'button';
        plus.className =
          'w-6 h-6 rounded-full bg-sunset-600 text-slate-900 flex items-center justify-center text-sm shadow-glass';
        plus.textContent = '+';

        minus.addEventListener('click', () => {
          const current = cart[item.id]?.quantity || 0;
          if (current <= 0) return;
          cart[item.id].quantity = current - 1;
          if (cart[item.id].quantity === 0) delete cart[item.id];
          qty.textContent = cart[item.id]?.quantity || 0;
          updateCart();
        });

        plus.addEventListener('click', () => {
          const current = cart[item.id]?.quantity || 0;
          cart[item.id] = {
            ...item,
            quantity: current + 1
          };
          qty.textContent = cart[item.id].quantity;
          updateCart();
        });

        qtyControls.append(minus, qty, plus);
        controls.append(price, qtyControls);

        row.append(info, controls);
        section.appendChild(row);
      });

      menuContainer.appendChild(section);
    });
  }

  function updateCart() {
    const items = Object.values(cart);

    if (!items.length) {
      cartItemsEl.innerHTML = '';
      cartItemsEl.appendChild(cartEmptyEl);
      cartEmptyEl.classList.remove('hidden');
      totalAmountEl.textContent = formatCurrency(0);
      totalCaloriesEl.textContent = '0 kcal';
      totalProteinEl.textContent = '0 g';
      confirmOrderBtn.disabled = false;
      return;
    }

    cartEmptyEl.classList.add('hidden');
    cartItemsEl.innerHTML = '';

    let total = 0;
    let totalCalories = 0;
    let totalProtein = 0;

    items.forEach((item) => {
      total += item.price * item.quantity;
      totalCalories += item.calories * item.quantity;
      totalProtein += item.protein * item.quantity;

      const row = document.createElement('div');
      row.className =
        'flex items-center justify-between gap-2 rounded-2xl bg-white/5 border border-white/15 px-2 py-2';

      const left = document.createElement('div');
      left.className = 'min-w-0';
      left.innerHTML = `
        <p class="text-xs font-medium truncate">${item.name}</p>
        <p class="text-[11px] text-cream-100/70">
          ${item.quantity} × ${formatCurrency(item.price)}
        </p>
      `;

      const right = document.createElement('div');
      right.className = 'text-right text-[11px]';
      right.innerHTML = `
        <p class="font-semibold">${formatCurrency(item.price * item.quantity)}</p>
        <p class="text-cream-100/70">${item.calories * item.quantity} kcal • ${
        item.protein * item.quantity
      } g</p>
      `;

      row.append(left, right);
      cartItemsEl.appendChild(row);
    });

    totalAmountEl.textContent = formatCurrency(total);
    totalCaloriesEl.textContent = `${totalCalories} kcal`;
    totalProteinEl.textContent = `${totalProtein} g`;
  }

  clearCartBtn.addEventListener('click', () => {
    Object.keys(cart).forEach((key) => delete cart[key]);
    renderMenu();
    updateCart();
  });

  confirmOrderBtn.addEventListener('click', async () => {
    const items = Object.values(cart);
    if (!items.length) return;

    // Resolve table number from input or fallback
    let tableNumber = currentTable;
    if (tableInput) {
      const value = tableInput.value.trim();
      if (!value) {
        alert('Please enter your table number before confirming the order.');
        return;
      }
      tableNumber = value;
    }

    if (tableNumberSpan) {
      tableNumberSpan.textContent = tableNumber;
    }

    confirmOrderBtn.disabled = true;
    try {
      const payload = {
        table: tableNumber,
        items: items.map((it) => ({ id: it.id, quantity: it.quantity }))
      };

      // Emit real-time place-order event so server can adjust inventory
      socket.emit('place-order', {
        table: tableNumber,
        tableNumber,
        items: payload.items
      });

      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      if (!res.ok) {
        throw new Error('Failed to confirm order');
      }
      const data = await res.json();

      // Show digital receipt
      const order = data.order;
      receiptEl.classList.remove('hidden');
      receiptIdEl.textContent = order.id;
      receiptTableEl.textContent = order.table;
      receiptTotalEl.textContent = formatCurrency(order.total);

      receiptItemsEl.innerHTML = '';
      order.items.forEach((it) => {
        const row = document.createElement('div');
        row.className =
          'flex items-center justify-between gap-2 text-[11px] text-cream-100/80';
        row.innerHTML = `
          <span class="truncate">${it.quantity} × ${it.name}</span>
          <span>${formatCurrency(it.lineTotal)}</span>
        `;
        receiptItemsEl.appendChild(row);
      });

      // Save "usual" summary for this table
      const summaryText = order.items
        .map((it) => `${it.quantity}× ${it.name}`)
        .join(', ');
      saveLastOrder(tableNumber, {
        id: order.id,
        total: order.total,
        summary: summaryText,
        createdAt: order.createdAt
      });
      saveLastReceipt(order);
      renderSmartBar();

      // Reset cart
      Object.keys(cart).forEach((key) => delete cart[key]);
      renderMenu();
      updateCart();
    } catch (e) {
      console.error(e);
      alert('Unable to confirm order. Please try again.');
    } finally {
      confirmOrderBtn.disabled = false;
    }
  });

  async function loadInitial() {
    try {
      const [menuRes, offersRes] = await Promise.all([
        fetch('/api/menu'),
        fetch('/api/offers')
      ]);
      menuItems = await menuRes.json();
      const offers = await offersRes.json();
      renderMenu();
      renderSmartBar();
      renderOffers(offers);
    } catch (e) {
      console.error(e);
    }
  }

  // Live updates
  socket.on('inventory:update', (item) => {
    const index = menuItems.findIndex((m) => m.id === item.id);
    if (index !== -1) {
      menuItems[index] = { ...menuItems[index], ...item };
      renderMenu();
      updateCart();
    }
  });

  socket.on('offers:update', (offers) => {
    renderOffers(offers);
  });

  // Live crowd status updates
  socket.on('crowd-update', (statusText) => {
    if (!crowdStatusEl || typeof statusText !== 'string') return;
    crowdStatusEl.textContent = statusText;
  });

   // Ambient activity feed from orders
  socket.on('order:new', (order) => {
    if (!order || !order.id || !order.table) return;
    const entry = `New order from Table ${order.table}`;
    activityFeed.unshift(entry);
    activityFeed = activityFeed.slice(0, 3);
    renderSmartBar();
  });

  socket.on('order:update', (order) => {
    if (!order || !order.id || !order.table || !order.status) return;
    const entry = `Order ${order.id} for Table ${order.table} is ${order.status}`;
    activityFeed.unshift(entry);
    activityFeed = activityFeed.slice(0, 3);
    renderSmartBar();
  });
  // Receive full menu updates pushed from the server
  socket.on('menu-update', (menu) => {
    if (!Array.isArray(menu)) return;
    menuItems = menu.slice();
    renderMenu();
    updateCart();
  });

  // Listen for order status changes from the kitchen
  socket.on('order-status-changed', (payload) => {
    if (!payload || !payload.orderId || !payload.status) return;

    // Only react if the visible receipt matches this order
    if (receiptIdEl && receiptIdEl.textContent === payload.orderId) {
      const statusLabel = document.getElementById('receipt-status');
      if (statusLabel) {
        statusLabel.textContent = payload.status;
      } else {
        alert(
          `Your order ${payload.orderId} status is now: ${payload.status}`
        );
      }
    }
  });

  loadInitial();
})();

