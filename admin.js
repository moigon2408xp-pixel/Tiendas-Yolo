/**
 * ============================================================================
 * TIENDAS YOLO® — BACKOFFICE & GESTIÓN ADMINISTRATIVA (admin.js)
 * Panel de Gestión, Finanzas Completas, Pedidos, Inventario con SKU Único,
 * CRM de Manicuristas, Mostrador Rápido y Cierre de Caja Diario (Reporte Z)
 * ============================================================================
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'TIENDAS_YOLO_DATA_V2';
  const PIN_SESSION_KEY = 'TY_ADMIN_AUTH';
  const DEFAULT_SHEETS_URL = "https://script.google.com/macros/s/AKfycby7q4Lyy_RF3qFjW2jdzKVqKQHODW2tMTBEBbG4EcFXosdrzE_iOCxeodVWYis0_-1QCQ/exec";
  const BCV_API_URL = "https://ve.dolarapi.com/v1/dolares/oficial";

  let state = {
    adminTab: 'admin-dashboard',
    products: [],
    orders: [],
    quotes: [],
    finances: [],
    clients: [],
    config: {},
    isSyncing: false
  };

  // ============================================================================
  // CÓDIGOS SKU ÚNICOS E IRREPETIBLES POR PRODUCTO
  // ============================================================================
  const SKU_CATEGORY_PREFIXES = {
    'Esmaltes y Geles': 'ESM',
    'Kits': 'KIT',
    'Pinceles y Herramientas': 'PIN',
    'Tips y Extensiones': 'TIP',
    'Líquidos y Preparación': 'LIQ',
    'Pestañas y Belleza': 'PES',
    'Decoración': 'DEC'
  };

  function generateUniqueProductSKU(category, currentProducts = []) {
    const prefix = SKU_CATEGORY_PREFIXES[category] || 'YOLO';
    const regex = new RegExp(`^${prefix}-(\\d{3,})$`, 'i');

    let highestNum = 0;
    (currentProducts || []).forEach(p => {
      if (p && p.sku) {
        const match = p.sku.trim().match(regex);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num > highestNum) highestNum = num;
        }
      }
    });

    let nextNum = highestNum + 1;
    let candidateSKU = `${prefix}-${String(nextNum).padStart(3, '0')}`;

    // Doble verificación para garantizar que sea 100% irrepetible
    const existingSkus = new Set((currentProducts || []).map(p => (p.sku || '').toUpperCase()));
    while (existingSkus.has(candidateSKU.toUpperCase())) {
      nextNum++;
      candidateSKU = `${prefix}-${String(nextNum).padStart(3, '0')}`;
    }

    return candidateSKU;
  }



  // ============================================================================
  // SEGURIDAD & MULTI-USUARIO CON PIN DE ACCESO
  // ============================================================================
  const ADMIN_USERS = {
    carlos: {
      id: 'carlos',
      name: '👑 Carlos Morillo (Dueño / Fundador)',
      role: 'Dirección General & Propietario',
      pin: '1234'
    },
    iyasely: {
      id: 'iyasely',
      name: '👑 Iyasely Beltran (Dueña / Fundadora)',
      role: 'Dirección General & Propietaria',
      pin: '1234'
    },
    moises: {
      id: 'moises',
      name: '👤 Moisés González (Soporte Técnico & Dev)',
      role: 'Administrador de Sistemas & Dev',
      pin: '2026'
    }
  };
  // Compatibilidad con sesiones previas
  ADMIN_USERS.yaceli = ADMIN_USERS.iyasely;

  function checkAuthentication() {
    const isAuth = sessionStorage.getItem(PIN_SESSION_KEY);
    const pinModal = document.getElementById('pin-lock-modal');
    if (!pinModal) return;

    const activeUserId = sessionStorage.getItem('TY_ADMIN_ACTIVE_USER') || 'carlos';
    const profileNameEl = document.getElementById('admin-profile-name');
    if (profileNameEl && ADMIN_USERS[activeUserId]) {
      profileNameEl.textContent = ADMIN_USERS[activeUserId].name;
    }

    if (isAuth === 'true') {
      pinModal.style.display = 'none';
    } else {
      pinModal.style.display = 'flex';
      const userSelect = document.getElementById('select-admin-user');
      if (userSelect) userSelect.value = activeUserId;
      const input = document.getElementById('input-admin-pin');
      if (input) {
        input.value = '';
        input.focus();
      }
    }
  }

  function handleUnlock() {
    const userSelect = document.getElementById('select-admin-user');
    const selectedUserId = userSelect ? userSelect.value : 'carlos';
    const userObj = ADMIN_USERS[selectedUserId] || ADMIN_USERS.carlos;

    const input = document.getElementById('input-admin-pin');
    const enteredPin = input.value.trim();

    // Moisés puede usar el PIN configurado en Ajustes o su predeterminado 2026
    const expectedPin = (selectedUserId === 'moises' && state.config.adminPin) ? String(state.config.adminPin) : userObj.pin;

    if (enteredPin === expectedPin) {
      sessionStorage.setItem(PIN_SESSION_KEY, 'true');
      sessionStorage.setItem('TY_ADMIN_ACTIVE_USER', selectedUserId);
      const profileNameEl = document.getElementById('admin-profile-name');
      if (profileNameEl) profileNameEl.textContent = userObj.name;
      document.getElementById('pin-lock-modal').style.display = 'none';
      showToast(`¡Bienvenido, ${userObj.name}!`, "success");
      renderAllAdminModules();
    } else {
      showToast(`PIN incorrecto para ${userObj.role}.`, "error");
      input.value = '';
      input.focus();
    }
  }

  function handleLockSession() {
    sessionStorage.removeItem(PIN_SESSION_KEY);
    checkAuthentication();
  }

  // ============================================================================
  // CARGA, SEED DATA Y PERSISTENCIA DE DATOS
  // ============================================================================
  function loadState() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        state.products = parsed.products || [];
        state.orders = parsed.orders || [];
        state.quotes = parsed.quotes || [];
        state.finances = parsed.finances || [];
        state.clients = parsed.clients || [];
        state.config = parsed.config || {};
      }
    } catch (e) {
      console.error("Error al cargar datos en admin:", e);
    }

    // Configuración por defecto permanente
    if (!state.config.sheetsApiUrl || state.config.sheetsApiUrl.trim() === '') {
      state.config.sheetsApiUrl = DEFAULT_SHEETS_URL;
    }
    if (!state.config.adminPin) {
      state.config.adminPin = '2026';
    }
    if (!state.config.rateBCV) {
      state.config.rateBCV = 887.30;
    }

    // Seed de Manicuristas / CRM si está vacío para dar valor inmediato (solo primera vez)
    const clientsSeeded = localStorage.getItem('TY_CLIENTS_SEEDED');
    if (!state.clients || (!clientsSeeded && state.clients.length === 0)) {
      state.clients = [
        {
          id: "CLI-001",
          nombre: "Andrea Gómez",
          telefono: "0414-6123456",
          salonNegocio: "Glow Nails Studio",
          zonaMaracaibo: "Bella Vista, Av. 4",
          nivelFidelidad: "VIP Oro (15% desc.)",
          totalPedidos: 18,
          totalCompradoUSD: 420.00,
          instagram: "@glownails.mcbo"
        },
        {
          id: "CLI-002",
          nombre: "Valentina Morales",
          telefono: "0424-7890123",
          salonNegocio: "Valentina Morales Nail Academy",
          zonaMaracaibo: "Calle 72 / 5 de Julio",
          nivelFidelidad: "Academia / Mayorista (15% desc.)",
          totalPedidos: 24,
          totalCompradoUSD: 680.00,
          instagram: "@valentinamoralesacademy"
        },
        {
          id: "CLI-003",
          nombre: "Dayana Barboza",
          telefono: "0412-3456789",
          salonNegocio: "Dayana Nails & Spa",
          zonaMaracaibo: "Delicias Norte",
          nivelFidelidad: "VIP Plata (10% desc.)",
          totalPedidos: 12,
          totalCompradoUSD: 295.00,
          instagram: "@dayananails.spa"
        },
        {
          id: "CLI-004",
          nombre: "Karla Rincón",
          telefono: "0416-5551234",
          salonNegocio: "Karla Acrílicas Studio",
          zonaMaracaibo: "San Francisco",
          nivelFidelidad: "Manicurista Frecuente (5% desc.)",
          totalPedidos: 8,
          totalCompradoUSD: 185.00,
          instagram: "@karla.acrilicas"
        },
        {
          id: "CLI-005",
          nombre: "Sofía Martínez",
          telefono: "0414-2223344",
          salonNegocio: "Nails & Lashes By Sofi",
          zonaMaracaibo: "La Lago",
          nivelFidelidad: "VIP Plata (10% desc.)",
          totalPedidos: 9,
          totalCompradoUSD: 230.00,
          instagram: "@nailsbysofi.ve"
        }
      ];
      localStorage.setItem('TY_CLIENTS_SEEDED', 'true');
      saveState();
    }

    updateCloudIndicator();
  }

  function saveState() {
    try {
      const existing = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      existing.products = state.products;
      existing.orders = state.orders;
      existing.quotes = state.quotes;
      existing.finances = state.finances;
      existing.clients = state.clients;
      existing.config = state.config;
      existing.savedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
    } catch (e) {
      console.warn("No se pudo guardar en admin:", e);
    }
  }
  const saveData = saveState;

  function updateCloudIndicator() {
    const pill = document.getElementById('topbar-cloud-pill');
    const text = document.getElementById('topbar-cloud-text');
    if (!pill || !text) return;

    if (state.config.sheetsApiUrl && state.config.sheetsApiUrl.trim() !== '') {
      pill.className = 'cloud-admin-pill online';
      text.textContent = 'Sheets Conectado';
    } else {
      pill.className = 'cloud-admin-pill';
      text.textContent = 'Almacenamiento Local';
    }
  }

  function normalizeSheetProduct(r) {
    if (!r) return null;
    if (r.id && r.nombre !== undefined) return r;
    let colores = [];
    if (r.Colores_JSON) {
      try {
        const parsed = JSON.parse(String(r.Colores_JSON));
        if (Array.isArray(parsed)) colores = parsed;
      } catch (e) {}
    }
    let img = String(r.Imagen_URL || r.imagenURL || 'logo-yolo.png').trim();
    if (img === 'assets/logo-yolo.jpeg' || img === 'logo-yolo.jpeg') img = 'logo-yolo.png';
    const obj = {
      id: String(r.ID_Producto || r.id || ('TY-PROD-' + Date.now())).trim(),
      sku: String(r.SKU || r.sku || '').trim(),
      nombre: String(r.Nombre || r.nombre || '').trim(),
      categoria: String(r.Categoria || r.categoria || 'Otros').trim(),
      descripcion: String(r.Descripcion || r.descripcion || '').trim(),
      precioUSD: Number(r.Precio_Venta_USD !== undefined ? r.Precio_Venta_USD : (r.precioUSD || 0)),
      costoUSD: Number(r.Costo_USD !== undefined ? r.Costo_USD : (r.costoUSD || 0)),
      stockActual: Number(r.Stock_Actual !== undefined ? r.Stock_Actual : (r.stockActual || 0)),
      stockMinimo: Number(r.Stock_Minimo !== undefined ? r.Stock_Minimo : (r.stockMinimo || 5)),
      unidad: String(r.Unidad || r.unidad || 'Unidad').trim(),
      destacado: String(r.Destacado || r.destacado || 'NO').trim(),
      activo: String(r.Activo || r.activo || 'SI').trim(),
      imagenURL: img
    };
    if (colores.length > 0) obj.colores = colores;
    return obj;
  }

  function compressImageAdmin(file, callback) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (evt) {
      const img = new Image();
      img.onload = function () {
        const canvas = document.createElement('canvas');
        const MAX_DIM = 900;
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > MAX_DIM) { height = Math.round(height * (MAX_DIM / width)); width = MAX_DIM; }
        } else {
          if (height > MAX_DIM) { width = Math.round(width * (MAX_DIM / height)); height = MAX_DIM; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        callback(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = evt.target.result;
    };
    reader.readAsDataURL(file);
  }

  async function syncCatalogFromCloudAdmin(silent = true) {
    const res = await syncWithSheets('get_all_data');
    if (res && res.success && res.data && Number(res.data.storageVersion || 0) >= 2) {
      if (Array.isArray(res.data.inventario) && res.data.inventario.length > 0) {
        state.products = res.data.inventario.map(normalizeSheetProduct).filter(Boolean);
      }
      saveState();
      renderAllAdminModules();
      if (!silent) showToast('☁️ Catálogo sincronizado desde Google Sheets + Drive.', 'success');
      return true;
    }
    return false;
  }

  // ============================================================================
  // SINCRONIZACIÓN PERMANENTE CON GOOGLE SHEETS
  // ============================================================================
  async function syncWithSheets(action, payload = null) {
    const apiUrl = state.config.sheetsApiUrl || DEFAULT_SHEETS_URL;
    if (!apiUrl || !apiUrl.startsWith('http')) {
      return { success: false, offline: true, message: "URL de Google Apps Script no configurada." };
    }

    state.isSyncing = true;
    if (action !== 'get_all_data') {
      showToast("Sincronizando con Google Sheets...", "info");
    }

    try {
      const requestOptions = {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: action,
          data: payload || {}
        })
      };

      const res = await fetch(apiUrl, requestOptions);
      const json = await res.json();
      state.isSyncing = false;

      if (json.success) {
        if (action !== 'get_all_data' && action !== 'upload_photo') {
          showToast("¡Sincronizado con la nube exitosamente!", "success");
        }
        return { success: true, data: json.data };
      } else {
        if (action !== 'get_all_data') {
          showToast("Respuesta de Sheets: " + (json.error || "Operación procesada"), "info");
        }
        return { success: false, error: json.error };
      }
    } catch (err) {
      state.isSyncing = false;
      console.warn("Sync Sheets (fallback offline):", err);
      return { success: false, offline: true, error: String(err && err.message || err) };
    }
  }

  // ============================================================================
  // RENDERIZADO DE TODOS LOS MÓDULOS
  // ============================================================================
  function renderAllAdminModules() {
    renderAdminDashboard();
    renderAdminOrders();
    renderAdminQuotes();
    renderFinancesTable();
    renderInventoryTable();
    renderClientsGrid();
    loadSettingsInputs();
  }

  // DASHBOARD GENERAL
  function renderAdminDashboard() {
    const rate = Number(state.config.rateBCV || 887.30);

    const totalSalesUSD = state.orders
      .filter(o => o.estado !== 'Cancelado')
      .reduce((sum, o) => sum + Number(o.totalUSD || 0), 0);

    const totalSalesBs = totalSalesUSD * rate;

    const totalCosts = state.finances
      .filter(f => f.tipo === 'Costo')
      .reduce((sum, f) => sum + Number(f.montoUSD || 0), 0);

    const totalExpenses = state.finances
      .filter(f => f.tipo === 'Gasto')
      .reduce((sum, f) => sum + Number(f.montoUSD || 0), 0);

    const netProfitUSD = totalSalesUSD - (totalCosts + totalExpenses);
    const profitMargin = totalSalesUSD > 0 ? ((netProfitUSD / totalSalesUSD) * 100).toFixed(1) : 0;

    const activeOrders = state.orders.filter(o => o.estado !== 'Entregado' && o.estado !== 'Cancelado').length;
    const deliveredOrders = state.orders.filter(o => o.estado === 'Entregado').length;
    const lowStockCount = state.products.filter(p => p.stockActual <= (p.stockMinimo || 5)).length;

    // Actualizar KPIs del Dashboard
    const salesUsdEl = document.getElementById('kpi-total-sales-usd');
    if (salesUsdEl) salesUsdEl.textContent = `$${totalSalesUSD.toFixed(2)}`;
    const salesBsEl = document.getElementById('kpi-total-sales-bs');
    if (salesBsEl) salesBsEl.textContent = `Bs. ${totalSalesBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const profitUsdEl = document.getElementById('kpi-net-profit-usd');
    if (profitUsdEl) profitUsdEl.textContent = `$${netProfitUSD.toFixed(2)}`;
    const marginEl = document.getElementById('kpi-profit-margin');
    if (marginEl) marginEl.textContent = `Margen neto: ${profitMargin}%`;

    const activeCountEl = document.getElementById('kpi-active-orders-count');
    if (activeCountEl) activeCountEl.textContent = activeOrders;
    const deliveredCountEl = document.getElementById('kpi-orders-delivered-count');
    if (deliveredCountEl) deliveredCountEl.textContent = `${deliveredOrders} entregados con éxito`;
    const lowStockEl = document.getElementById('kpi-low-stock-count');
    if (lowStockEl) lowStockEl.textContent = lowStockCount;

    // Balances de Cajas y Cuentas
    renderAccountsBalance();

    // Pedidos Recientes
    renderRecentOrders();

    // Barra visual de finanzas
    renderFinanceBars(totalSalesUSD, totalCosts, totalExpenses);
  }

  function renderAccountsBalance() {
    const container = document.getElementById('dashboard-accounts-container');
    if (!container) return;

    const rate = Number(state.config.rateBCV || 887.30);
    const accounts = [
      { name: '💵 Efectivo $', key: 'Efectivo $' },
      { name: '📲 Pago Móvil (Bs)', key: 'Pago Móvil' },
      { name: '🟡 Binance Pay ($)', key: 'Binance' }
    ];

    container.innerHTML = accounts.map(acc => {
      const balanceUSD = state.finances
        .filter(f => f.cuentaMetodo === acc.key)
        .reduce((sum, f) => {
          if (f.tipo === 'Ingreso') return sum + Number(f.montoUSD || 0);
          if (f.tipo === 'Gasto' || f.tipo === 'Costo' || f.tipo === 'Retiro') return sum - Number(f.montoUSD || 0);
          return sum;
        }, 0);

      const balanceBs = balanceUSD * rate;

      return `
        <div class="account-card-mini">
          <h5 class="account-name">${acc.name}</h5>
          <span class="account-bal-usd">$${balanceUSD.toFixed(2)}</span>
          <span class="account-bal-bs">Bs. ${balanceBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
        </div>
      `;
    }).join('');
  }

  function renderRecentOrders() {
    const container = document.getElementById('dashboard-recent-orders-container');
    if (!container) return;

    const recents = state.orders.slice(0, 4);
    if (recents.length === 0) {
      container.innerHTML = `<p style="font-size: 0.85rem; color: var(--text-muted); text-align: center; padding: 12px;">No hay pedidos registrados aún.</p>`;
      return;
    }

    container.innerHTML = recents.map(o => `
      <div class="recent-order-item">
        <div>
          <span class="recent-order-client">${o.cliente}</span>
          <span class="recent-order-meta">#${o.id} • ${o.tipoEntrega}</span>
        </div>
        <div style="text-align: right;">
          <strong style="color: var(--ty-primary);">$${Number(o.totalUSD).toFixed(2)}</strong>
          <div><span class="status-badge status-${(o.estado || 'Pendiente').replace(/\s+/g, '-')}">${o.estado || 'Pendiente'}</span></div>
        </div>
      </div>
    `).join('');
  }

  function renderFinanceBars(income, costs, expenses) {
    const container = document.getElementById('dashboard-finance-bars');
    if (!container) return;

    const total = Math.max(income, costs + expenses, 1);
    const inPct = Math.min(100, Math.round((income / total) * 100));
    const costPct = Math.min(100, Math.round((costs / total) * 100));
    const expPct = Math.min(100, Math.round((expenses / total) * 100));

    container.innerHTML = `
      <div class="fin-bar-item">
        <div class="fin-bar-labels">
          <span>🟢 Ingresos por Ventas de Insumos</span>
          <strong>$${income.toFixed(2)} (${inPct}%)</strong>
        </div>
        <div class="progress-track">
          <div class="progress-fill fill-in" style="width: ${inPct}%"></div>
        </div>
      </div>

      <div class="fin-bar-item">
        <div class="fin-bar-labels">
          <span>🔴 Costo de Mercancía e Insumos</span>
          <strong>$${costs.toFixed(2)} (${costPct}%)</strong>
        </div>
        <div class="progress-track">
          <div class="progress-fill fill-cost" style="width: ${costPct}%"></div>
        </div>
      </div>

      <div class="fin-bar-item">
        <div class="fin-bar-labels">
          <span>🟠 Gastos Operativos (Delivery, Empaques, Publicidad)</span>
          <strong>$${expenses.toFixed(2)} (${expPct}%)</strong>
        </div>
        <div class="progress-track">
          <div class="progress-fill fill-exp" style="width: ${expPct}%"></div>
        </div>
      </div>
    `;
  }

  // GESTIÓN DE PEDIDOS
  function renderAdminOrders(filterStatus = 'all') {
    const container = document.getElementById('admin-orders-container');
    if (!container) return;

    const counts = {
      all: state.orders.length,
      pending: state.orders.filter(o => o.estado === 'Pendiente').length,
      confirmed: state.orders.filter(o => o.estado === 'Confirmado').length,
      prep: state.orders.filter(o => o.estado === 'En Preparación').length,
      delivery: state.orders.filter(o => o.estado === 'En Delivery').length,
      delivered: state.orders.filter(o => o.estado === 'Entregado').length
    };

    const countAllEl = document.getElementById('count-filter-all');
    if (countAllEl) countAllEl.textContent = counts.all;
    const countPendEl = document.getElementById('count-filter-pending');
    if (countPendEl) countPendEl.textContent = counts.pending;
    const countConfEl = document.getElementById('count-filter-confirmed');
    if (countConfEl) countConfEl.textContent = counts.confirmed;
    const countPrepEl = document.getElementById('count-filter-prep');
    if (countPrepEl) countPrepEl.textContent = counts.prep;
    const countDelivEl = document.getElementById('count-filter-delivery');
    if (countDelivEl) countDelivEl.textContent = counts.delivery;
    const countDvdEl = document.getElementById('count-filter-delivered');
    if (countDvdEl) countDvdEl.textContent = counts.delivered;

    const pendingHeaderBadge = document.getElementById('admin-orders-pending-count');
    if (pendingHeaderBadge) pendingHeaderBadge.textContent = counts.pending + counts.confirmed;

    let filtered = state.orders;
    if (filterStatus !== 'all') {
      filtered = state.orders.filter(o => o.estado === filterStatus);
    }

    if (filtered.length === 0) {
      container.innerHTML = `
        <div style="text-align: center; padding: 40px; background: var(--bg-surface); border-radius: var(--radius-lg); border: 1px dashed var(--border-light);">
          <span style="font-size: 2.4rem;">📦</span>
          <p style="font-weight: 700; margin-top: 8px;">No hay pedidos en este estado.</p>
        </div>
      `;
      return;
    }

    container.innerHTML = filtered.map(order => {
      const rate = Number(state.config.rateBCV || 887.30);
      const totalBs = Number(order.totalUSD) * rate;
      const clientName = order.cliente || order.clientName || 'Cliente';
      const orderDate = order.fecha || order.date || '';
      const delType = order.tipoEntrega || order.deliveryType || 'Delivery';
      const clientAddr = order.direccion || order.clientAddress || '';
      const phone = order.telefono || order.clientPhone || '';
      const payMethod = order.metodoPago || order.paymentMethod || 'Pago Móvil';
      const payRef = order.referenciaPago || order.paymentRef || '';
      const payBank = order.bancoOrigen || order.paymentBank || '';
      const voucher = order.voucherImg || null;

      // Enlace de Google Maps para el conductor en vehículo
      let navUrl = order.deliveryNavUrl || null;
      if (!navUrl) {
        const rawCoords = order.deliveryCoords || (clientAddr && /(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/.test(clientAddr) ? clientAddr : null);
        if (rawCoords) {
          navUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(rawCoords)}`;
        }
      }

      return `
        <div class="admin-order-card">
          <div class="admin-order-card-header">
            <div>
              <span class="order-id-badge">#${order.id}</span>
              <strong style="margin-left: 8px; font-size: 1.05rem;">${clientName}</strong>
              <div style="font-size: 0.78rem; color: var(--text-muted); margin-top: 2px;">
                📅 ${orderDate} • 📍 ${delType} ${clientAddr ? `(${clientAddr})` : ''}
              </div>
            </div>
            <div style="text-align: right;">
              <span class="status-badge status-${(order.estado || 'Pendiente').replace(/\s+/g, '-')}">${order.estado || 'Pendiente'}</span>
              <div style="font-size: 1.15rem; font-weight: 800; color: var(--ty-primary); margin-top: 4px;">
                $${Number(order.totalUSD).toFixed(2)}
              </div>
              <div style="font-size: 0.76rem; color: var(--text-secondary);">
                Bs. ${totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            </div>
          </div>

          <div class="admin-order-body">
            <div class="order-items-compact">
              <strong>Insumos:</strong> ${order.items ? order.items.map(i => `${i.qty || i.quantity || 1}x ${i.nombre}`).join(', ') : 'Insumos de uñas'}
            </div>
            <div class="order-payment-meta">
              <span>💳 <strong>Pago:</strong> ${payMethod}</span>
              ${payRef ? `<span>🔖 <strong>Ref:</strong> ${payRef}</span>` : ''}
              ${payBank ? `<span>🏦 <strong>Banco:</strong> ${payBank}</span>` : ''}
              ${phone ? `<span>📱 <strong>WhatsApp:</strong> ${phone}</span>` : ''}
            </div>
          </div>

          <div class="admin-order-footer">
            <div style="display: flex; align-items: center; gap: 8px;">
              <label style="font-size: 0.8rem; font-weight: 700;">Cambiar Estado:</label>
              <select class="select-order-status" data-order-id="${order.id}" style="padding: 5px 8px; font-size: 0.8rem; border-radius: 6px;">
                <option value="Pendiente" ${order.estado === 'Pendiente' ? 'selected' : ''}>⏳ Pendiente</option>
                <option value="Confirmado" ${order.estado === 'Confirmado' ? 'selected' : ''}>✅ Confirmado</option>
                <option value="En Preparación" ${order.estado === 'En Preparación' ? 'selected' : ''}>📦 En Preparación</option>
                <option value="En Delivery" ${order.estado === 'En Delivery' ? 'selected' : ''}>🚚 En Delivery</option>
                <option value="Entregado" ${order.estado === 'Entregado' ? 'selected' : ''}>🎉 Entregado</option>
                <option value="Cancelado" ${order.estado === 'Cancelado' ? 'selected' : ''}>❌ Cancelado</option>
              </select>
            </div>

            <div style="display: flex; gap: 8px; flex-wrap: wrap;">
              ${navUrl ? `
                <a href="${navUrl}" target="_blank" rel="noopener noreferrer" class="btn-primary" style="padding: 6px 12px; font-size: 0.8rem; text-decoration: none; display: inline-flex; align-items: center; gap: 4px; background: #0f9d58; color: #fff;" title="Abrir ruta directa en Google Maps para el chofer">
                  🚗 Ruta en Maps
                </a>
              ` : ''}
              ${voucher ? `
                <button class="btn-secondary" style="padding: 6px 12px; font-size: 0.8rem; display: inline-flex; align-items: center; gap: 4px; border-color: var(--ty-primary); font-weight: 700;" data-action="view-voucher" data-order-id="${order.id}">
                  📸 Ver Comprobante
                </button>
              ` : ''}
              <button class="btn-whatsapp-outline" style="padding: 6px 12px; font-size: 0.8rem;" data-action="notify-client" data-order-id="${order.id}">
                📲 Notificar
              </button>
              <button class="btn-secondary" style="padding: 6px 12px; font-size: 0.8rem;" data-action="print-ticket" data-order-id="${order.id}">
                📄 Comprobante
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    // Escuchadores
    container.querySelectorAll('.select-order-status').forEach(select => {
      select.addEventListener('change', () => {
        const orderId = select.dataset.orderId;
        const newStatus = select.value;
        const order = state.orders.find(o => o.id === orderId);
        if (order) {
          order.estado = newStatus;
          saveState();
          renderAdminDashboard();
          renderAdminOrders(filterStatus);
          showToast(`Pedido #${orderId} actualizado a "${newStatus}"`, "success");

          if (state.config.sheetsApiUrl) {
            syncWithSheets('update_order_status', { orderId: orderId, newStatus: newStatus });
          }
        }
      });
    });

    container.querySelectorAll('[data-action="view-voucher"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const order = state.orders.find(o => o.id === btn.dataset.orderId);
        if (order && order.voucherImg) {
          const viewer = document.getElementById('modal-voucher-viewer');
          const img = document.getElementById('voucher-viewer-img');
          const title = document.getElementById('voucher-viewer-title');
          const ref = document.getElementById('voucher-viewer-ref');
          if (viewer && img) {
            img.src = order.voucherImg;
            if (title) title.textContent = `📸 Comprobante • Pedido #${order.id} (${order.cliente || order.clientName || 'Cliente'})`;
            if (ref) ref.textContent = `Método: ${order.metodoPago || order.paymentMethod || 'Pago'} • Ref: ${order.referenciaPago || order.paymentRef || 'S/R'}`;
            viewer.style.display = 'flex';
          }
        } else {
          showToast("Este pedido no contiene captura de comprobante.", "info");
        }
      });
    });

    container.querySelectorAll('[data-action="notify-client"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const order = state.orders.find(o => o.id === btn.dataset.orderId);
        if (order && order.telefono) {
          let cleanPhone = order.telefono.replace(/\D/g, '');
          if (!cleanPhone.startsWith('58')) cleanPhone = '58' + cleanPhone.replace(/^0+/, '');
          
          let text = `✨ *¡Hola ${order.cliente}!* Te escribimos de *Tiendas Yolo®*.\n`;
          text += `Tu pedido *#${order.id}* se encuentra actualmente en estado: *${(order.estado || 'Confirmado').toUpperCase()}*.\n`;
          if (order.estado === 'En Delivery') {
            text += `🚚 El repartidor ya va en ruta hacia tu dirección: ${order.direccion}.\n`;
          } else if (order.estado === 'Confirmado') {
            text += `✅ Hemos confirmado tu pago de $${Number(order.totalUSD).toFixed(2)}. ¡Gracias por tu compra!\n`;
          }
          text += `\n_¡Gracias por preferir a Tiendas Yolo®!_ ✨`;

          window.open(`https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`, '_blank');
        } else {
          showToast("El pedido no tiene un número de teléfono válido.", "error");
        }
      });
    });

    container.querySelectorAll('[data-action="print-ticket"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const order = state.orders.find(o => o.id === btn.dataset.orderId);
        if (order) {
          showQuoteModal({
            id: order.id,
            fecha: order.fecha,
            cliente: order.cliente,
            telefono: order.telefono,
            salonAcademia: order.instagram || "Cliente Tiendas Yolo",
            items: order.items,
            subtotalUSD: order.subtotalUSD
          });
        }
      });
    });
  }

  // COTIZACIONES PRO
  function renderAdminQuotes(query = '') {
    const tbody = document.getElementById('quotes-table-body');
    if (!tbody) return;

    let filtered = state.quotes || [];
    if (query.trim() !== '') {
      const q = query.toLowerCase();
      filtered = filtered.filter(it => 
        (it.id && it.id.toLowerCase().includes(q)) ||
        (it.cliente && it.cliente.toLowerCase().includes(q)) ||
        (it.telefono && it.telefono.includes(q))
      );
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:20px; color:var(--text-muted);">No hay cotizaciones registradas. Genera una desde el carrito web o con el botón "+ Nueva Cotización Formal".</td></tr>`;
      return;
    }

    const rate = Number(state.config.rateBCV || 887.30);

    tbody.innerHTML = filtered.map(quote => {
      const totalUSD = Number(quote.subtotalUSD || quote.totalUSD || 0);
      const totalBs = totalUSD * rate;
      const itemsCount = quote.items ? quote.items.length : 0;
      const quoteDate = quote.fecha || quote.date || (quote.createdAt ? new Date(quote.createdAt).toLocaleDateString('es-VE') : new Date().toLocaleDateString('es-VE'));
      const quoteClient = quote.cliente || quote.clientName || 'Cliente / Manicurista';
      const quotePhone = quote.telefono || quote.clientPhone || '-';

      return `
        <tr>
          <td><span class="order-id-badge">${quote.id}</span></td>
          <td>${quoteDate}</td>
          <td><strong>${quoteClient}</strong></td>
          <td>${quotePhone}</td>
          <td>${itemsCount} insumos</td>
          <td><strong>$${totalUSD.toFixed(2)}</strong></td>
          <td>Bs. ${totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td>
            <button class="btn-primary" style="padding:4px 8px; font-size:0.75rem;" data-action="view-quote" data-id="${quote.id}">
              📄 Ver / Imprimir
            </button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-action="view-quote"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const q = (state.quotes || []).find(it => it.id === btn.dataset.id);
        if (q) showQuoteModal(q);
      });
    });
  }

  // Filtro de fechas contables
  function matchesFinancePeriod(dateStr, period) {
    if (!period || period === 'all') return true;
    if (!dateStr) return true;
    const now = new Date();
    let d;
    if (dateStr.includes('/')) {
      const parts = dateStr.split('/');
      d = new Date(parts[2], parts[1] - 1, parts[0]);
    } else {
      d = new Date(dateStr);
    }
    if (isNaN(d.getTime())) return true;

    if (period === 'today') {
      return d.toDateString() === now.toDateString();
    } else if (period === 'week') {
      // Semana contable en curso: de lunes a domingo
      const day = now.getDay();
      const diffToMon = (day === 0 ? -6 : 1) - day;
      const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMon);
      monday.setHours(0, 0, 0, 0);
      const sunday = new Date(monday);
      sunday.setDate(monday.getDate() + 6);
      sunday.setHours(23, 59, 59, 999);
      return d >= monday && d <= sunday;
    } else if (period === 'month') {
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    } else if (period === 'year') {
      return d.getFullYear() === now.getFullYear();
    } else if (period === 'custom') {
      if (state.financeCustomFrom && state.financeCustomTo) {
        const from = new Date(state.financeCustomFrom);
        from.setHours(0, 0, 0, 0);
        const to = new Date(state.financeCustomTo);
        to.setHours(23, 59, 59, 999);
        return d >= from && d <= to;
      }
      return true;
    }
    return true;
  }

  // FINANZAS MULTIDIVISA & LIBRO DIARIO
  function renderFinancesTable(filterQuery = '') {
    const tbody = document.getElementById('finances-table-body');
    if (!tbody) return;

    const rate = Number(state.config.rateBCV || 887.30);

    // Período contable seleccionado
    const period = state.financeDatePeriod || 'today';
    const periodFinances = state.finances.filter(f => matchesFinancePeriod(f.fecha, period));

    // Balances Multi-divisa en el período
    const pmEntries = periodFinances.filter(f => f.cuentaMetodo === 'Pago Móvil');
    const pmUSD = pmEntries.reduce((s, f) => f.tipo === 'Ingreso' ? s + Number(f.montoUSD || 0) : s - Number(f.montoUSD || 0), 0);
    const pmBs = pmUSD * rate;

    const cashEntries = periodFinances.filter(f => f.cuentaMetodo === 'Efectivo $');
    const cashUSD = cashEntries.reduce((s, f) => f.tipo === 'Ingreso' ? s + Number(f.montoUSD || 0) : s - Number(f.montoUSD || 0), 0);

    const binanceEntries = periodFinances.filter(f => f.cuentaMetodo === 'Binance');
    const binanceUSD = binanceEntries.reduce((s, f) => f.tipo === 'Ingreso' ? s + Number(f.montoUSD || 0) : s - Number(f.montoUSD || 0), 0);

    const curPmUsdEl = document.getElementById('cur-pm-usd');
    if (curPmUsdEl) curPmUsdEl.textContent = `$${pmUSD.toFixed(2)}`;
    const curPmBsEl = document.getElementById('cur-pm-bs');
    if (curPmBsEl) curPmBsEl.textContent = `Bs. ${pmBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    const curCashUsdEl = document.getElementById('cur-cash-usd');
    if (curCashUsdEl) curCashUsdEl.textContent = `$${cashUSD.toFixed(2)}`;
    const curBinanceUsdEl = document.getElementById('cur-binance-usd');
    if (curBinanceUsdEl) curBinanceUsdEl.textContent = `$${binanceUSD.toFixed(2)}`;

    // Resumen de Ganancias y Margen en el período
    const totalIn = periodFinances.filter(f => f.tipo === 'Ingreso').reduce((s, f) => s + Number(f.montoUSD || 0), 0);
    const totalCogs = periodFinances.filter(f => f.tipo === 'Costo').reduce((s, f) => s + Number(f.montoUSD || 0), 0);
    const totalExpenses = periodFinances.filter(f => f.tipo === 'Gasto').reduce((s, f) => s + Number(f.montoUSD || 0), 0);
    const totalFiscal = periodFinances.filter(f => f.tipo === 'Fiscal' || f.categoria === 'Impuestos y Fiscal').reduce((s, f) => s + Number(f.montoUSD || 0), 0);
    const net = totalIn - (totalCogs + totalExpenses + totalFiscal);
    const netPct = totalIn > 0 ? ((net / totalIn) * 100).toFixed(1) : 0;

    const inValEl = document.getElementById('fin-pill-in-val');
    if (inValEl) inValEl.textContent = `$${totalIn.toFixed(2)}`;
    const cogsValEl = document.getElementById('fin-pill-cogs-val');
    if (cogsValEl) cogsValEl.textContent = `$${totalCogs.toFixed(2)}`;
    const outValEl = document.getElementById('fin-pill-out-val');
    if (outValEl) outValEl.textContent = `$${totalExpenses.toFixed(2)}`;
    const netValEl = document.getElementById('fin-pill-net-val');
    if (netValEl) netValEl.textContent = `$${net.toFixed(2)}`;
    const netPctEl = document.getElementById('fin-pill-net-pct');
    if (netPctEl) netPctEl.textContent = `Margen: ${netPct}%`;

    // Gráfico Visual de Balance y Flujo
    renderFinancesVisualChart(totalIn, totalCogs, totalExpenses, totalFiscal, net);

    // Desglose de Gastos por Categoría
    renderExpenseCategoryBreakdown(totalCogs + totalExpenses + totalFiscal);

    // Filtro de Tabla
    let filtered = periodFinances;
    if (filterQuery.trim() !== '') {
      const q = filterQuery.toLowerCase();
      filtered = filtered.filter(f => 
        (f.descripcion && f.descripcion.toLowerCase().includes(q)) ||
        (f.categoria && f.categoria.toLowerCase().includes(q)) ||
        (f.cuentaMetodo && f.cuentaMetodo.toLowerCase().includes(q)) ||
        (f.id && f.id.toLowerCase().includes(q))
      );
    }

    if (filtered.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:20px; color:var(--text-muted);">No hay movimientos financieros registrados.</td></tr>`;
      return;
    }

    tbody.innerHTML = filtered.map(f => {
      let typeBadge = '🟢 Ingreso';
      let typeColor = '#10b981';
      if (f.tipo === 'Costo') { typeBadge = '🔴 Costo Mercancía'; typeColor = '#ef4444'; }
      if (f.tipo === 'Gasto') { typeBadge = '🟠 Gasto Operativo'; typeColor = '#f59e0b'; }
      if (f.tipo === 'Fiscal') { typeBadge = '🟣 Gasto Fiscal'; typeColor = '#8b5cf6'; }
      if (f.tipo === 'Retiro') { typeBadge = '🔵 Retiro Utilidad'; typeColor = '#3b82f6'; }

      return `
        <tr>
          <td>${f.fecha}</td>
          <td><span class="order-id-badge" style="font-size:0.75rem;">${f.id}</span></td>
          <td><strong style="color:${typeColor};">${typeBadge}</strong></td>
          <td>${f.categoria}</td>
          <td>${f.descripcion}</td>
          <td>${f.cuentaMetodo}</td>
          <td><strong style="color:${typeColor};">$${Number(f.montoUSD).toFixed(2)}</strong></td>
          <td>Bs. ${Number(f.montoBs || (f.montoUSD * rate)).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
          <td>
            <button class="btn-micro" data-action="delete-finance" data-id="${f.id}" title="Eliminar registro">🗑️</button>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-action="delete-finance"]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (confirm("¿Estás seguro de eliminar este registro contable?")) {
          state.finances = state.finances.filter(f => f.id !== btn.dataset.id);
          saveState();
          renderFinancesTable(filterQuery);
          renderAdminDashboard();
          showToast("Registro eliminado.", "info");
        }
      });
    });
  }

  function renderExpenseCategoryBreakdown(totalOutflow) {
    const container = document.getElementById('fin-expenses-category-breakdown');
    if (!container) return;

    const categories = {};
    state.finances
      .filter(f => f.tipo === 'Costo' || f.tipo === 'Gasto')
      .forEach(f => {
        const cat = f.categoria || 'Otro';
        categories[cat] = (categories[cat] || 0) + Number(f.montoUSD || 0);
      });

    const entries = Object.entries(categories).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) {
      container.innerHTML = `<p style="font-size:0.85rem; color:var(--text-muted); text-align:center; padding:10px;">No hay egresos registrados.</p>`;
      return;
    }

    container.innerHTML = entries.map(([cat, amount]) => {
      const pct = totalOutflow > 0 ? ((amount / totalOutflow) * 100).toFixed(1) : 0;
      return `
        <div class="expense-cat-progress-item">
          <div class="expense-cat-header">
            <span>${cat}</span>
            <span>$${amount.toFixed(2)} (${pct}%)</span>
          </div>
          <div class="expense-progress-bar-bg">
            <div class="expense-progress-bar-fill" style="width: ${pct}%;"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderFinancesVisualChart(totalIn, totalCogs, totalExpenses, totalFiscal, net) {
    const container = document.getElementById('fin-bar-chart-bars');
    if (!container) return;

    const maxVal = Math.max(totalIn, (totalCogs + totalExpenses + totalFiscal), Math.abs(net), 1);
    const calcWidth = (val) => Math.min(100, Math.max(val > 0 ? 3 : 0, (Math.abs(val) / maxVal) * 100)).toFixed(0);

    container.innerHTML = `
      <div class="fin-bar-item">
        <span class="fin-bar-label">📥 Ingresos (Ventas)</span>
        <div class="fin-bar-track">
          <div class="fin-bar-fill" style="width:${calcWidth(totalIn)}%; background:#10b981;"></div>
        </div>
        <span class="fin-bar-val" style="color:#10b981;">$${totalIn.toFixed(2)}</span>
      </div>
      <div class="fin-bar-item">
        <span class="fin-bar-label">📦 Costo Mercancía</span>
        <div class="fin-bar-track">
          <div class="fin-bar-fill" style="width:${calcWidth(totalCogs)}%; background:#ef4444;"></div>
        </div>
        <span class="fin-bar-val" style="color:#ef4444;">$${totalCogs.toFixed(2)}</span>
      </div>
      <div class="fin-bar-item">
        <span class="fin-bar-label">📤 Gastos Operativos</span>
        <div class="fin-bar-track">
          <div class="fin-bar-fill" style="width:${calcWidth(totalExpenses)}%; background:#f59e0b;"></div>
        </div>
        <span class="fin-bar-val" style="color:#f59e0b;">$${totalExpenses.toFixed(2)}</span>
      </div>
      <div class="fin-bar-item">
        <span class="fin-bar-label">🟣 Gastos Fiscales</span>
        <div class="fin-bar-track">
          <div class="fin-bar-fill" style="width:${calcWidth(totalFiscal)}%; background:#8b5cf6;"></div>
        </div>
        <span class="fin-bar-val" style="color:#8b5cf6;">$${totalFiscal.toFixed(2)}</span>
      </div>
      <div class="fin-bar-item" style="border-top:1px dashed var(--border-light); padding-top:6px; margin-top:4px;">
        <span class="fin-bar-label" style="font-weight:700;">💰 Utilidad Neta</span>
        <div class="fin-bar-track">
          <div class="fin-bar-fill" style="width:${calcWidth(net)}%; background:${net >= 0 ? 'linear-gradient(90deg, #10b981, #059669)' : '#ef4444'};"></div>
        </div>
        <span class="fin-bar-val" style="color:${net >= 0 ? '#10b981' : '#ef4444'}; font-size:0.95rem;">$${net.toFixed(2)}</span>
      </div>
    `;
  }

  // INVENTARIO CON SKU ÚNICO
  function renderInventoryTable(query = '') {
    const tbody = document.getElementById('inventory-table-body');
    if (!tbody) return;

    let filtered = state.products;
    if (query.trim() !== '') {
      const q = query.toLowerCase();
      filtered = filtered.filter(p => 
        p.nombre.toLowerCase().includes(q) ||
        p.categoria.toLowerCase().includes(q) ||
        (p.sku && p.sku.toLowerCase().includes(q))
      );
    }

    tbody.innerHTML = filtered.map(prod => {
      const marginUSD = prod.precioUSD - (prod.costoUSD || 0);
      const marginPct = prod.precioUSD > 0 ? ((marginUSD / prod.precioUSD) * 100).toFixed(0) : 0;
      
      let stockColor = '#10b981';
      let stockLabel = 'Normal';
      if (prod.stockActual <= 0) {
        stockColor = '#ef4444';
        stockLabel = 'Agotado';
      } else if (prod.stockActual <= (prod.stockMinimo || 5)) {
        stockColor = '#f59e0b';
        stockLabel = 'Stock Bajo';
      }

      return `
        <tr>
          <td>
            <div style="display:flex; align-items:center; gap:8px;">
              <img src="${prod.imagenURL || 'assets/logo-yolo.png'}" style="width:36px; height:36px; border-radius:6px; object-fit:cover; border:1px solid var(--border-light);" onerror="this.src='assets/logo-yolo.png'">
              <div>
                <strong>${prod.nombre}</strong>
                <div style="font-size:0.74rem; color:var(--text-muted);">${prod.unidad || 'Unidad'}</div>
              </div>
            </div>
          </td>
          <td>${prod.categoria}</td>
          <td style="white-space:nowrap !important;">
            <span class="sku-badge" style="font-family:monospace; font-size:0.84rem; font-weight:700; color:var(--ty-primary); background:var(--bg-subtle); padding:3px 8px; border-radius:4px; border:1px solid var(--border-rose); white-space:nowrap !important; display:inline-block;">
              ${prod.sku || '-'}
            </span>
          </td>
          <td><strong>$${prod.precioUSD.toFixed(2)}</strong></td>
          <td>$${(prod.costoUSD || 0).toFixed(2)}</td>
          <td><strong style="color:#10b981;">+$${marginUSD.toFixed(2)} (${marginPct}%)</strong></td>
          <td>
            <div style="display:flex; align-items:center; gap:6px;">
              <button class="btn-micro" data-action="stock-dec" data-id="${prod.id}">-</button>
              <strong style="font-size:1.05rem;">${prod.stockActual}</strong>
              <button class="btn-micro" data-action="stock-inc" data-id="${prod.id}">+</button>
            </div>
          </td>
          <td><span style="font-weight:700; color:${stockColor};">● ${stockLabel}</span></td>
          <td>
            <div style="display:flex; gap:6px;">
              <button class="btn-secondary" style="padding:4px 8px; font-size:0.75rem;" data-action="edit-product" data-id="${prod.id}">✏️ Editar</button>
              <button class="btn-secondary" style="padding:4px 8px; font-size:0.75rem; color:#ef4444; border-color:rgba(239,68,68,0.3);" data-action="delete-product" data-id="${prod.id}" title="Eliminar Insumo">🗑️</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-action="stock-inc"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prod = state.products.find(p => p.id === btn.dataset.id);
        if (prod) {
          prod.stockActual += 1;
          saveState();
          renderInventoryTable(query);
          if (state.config.sheetsApiUrl) {
            syncWithSheets('update_stock', { productId: prod.id, newStock: prod.stockActual });
          }
        }
      });
    });

    tbody.querySelectorAll('[data-action="stock-dec"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prod = state.products.find(p => p.id === btn.dataset.id);
        if (prod && prod.stockActual > 0) {
          prod.stockActual -= 1;
          saveState();
          renderInventoryTable(query);
          if (state.config.sheetsApiUrl) {
            syncWithSheets('update_stock', { productId: prod.id, newStock: prod.stockActual });
          }
        }
      });
    });

    tbody.querySelectorAll('[data-action="edit-product"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prod = state.products.find(p => p.id === btn.dataset.id);
        if (prod) openProductModal(prod);
      });
    });

    tbody.querySelectorAll('[data-action="delete-product"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prod = state.products.find(p => p.id === btn.dataset.id);
        if (prod && confirm(`¿Estás segura de eliminar permanentemente "${prod.nombre}" del catálogo?`)) {
          state.products = state.products.filter(p => p.id !== btn.dataset.id);
          saveState();
          renderInventoryTable(query);
          renderAdminDashboard();
          showToast(`🗑️ Insumo "${prod.nombre}" eliminado del inventario`, "info");
        }
      });
    });
  }

  // CLIENTES (CRM)
  function renderClientsGrid(query = '') {
    const container = document.getElementById('admin-clients-container');
    if (!container) return;

    // Cross-reference with orders to find active orders & historical counts
    state.clients.forEach(c => {
      const phoneClean = (c.telefono || '').replace(/\D/g, '');
      const clientOrders = state.orders.filter(o => {
        const oPhone = (o.clientPhone || '').replace(/\D/g, '');
        return (phoneClean && oPhone && (phoneClean.includes(oPhone) || oPhone.includes(phoneClean))) ||
               (o.cliente && o.cliente.toLowerCase() === (c.nombre || '').toLowerCase());
      });
      c._orders = clientOrders;
      c._orderCount = clientOrders.length;
      c._hasActiveOrder = clientOrders.some(o => ['Pendiente', 'Confirmado', 'En Preparación', 'En Delivery'].includes(o.estado));
      c._isVip = (c.nivelFidelidad && c.nivelFidelidad.includes('VIP')) || c._orderCount >= 10;
    });

    // Update filter counts in DOM
    const elAll = document.getElementById('crm-count-all');
    if (elAll) elAll.textContent = state.clients.length;
    const elActive = document.getElementById('crm-count-active');
    if (elActive) elActive.textContent = state.clients.filter(c => c._hasActiveOrder).length;
    const elVip = document.getElementById('crm-count-vip');
    if (elVip) elVip.textContent = state.clients.filter(c => c._isVip).length;
    const elHistory = document.getElementById('crm-count-history');
    if (elHistory) elHistory.textContent = state.clients.filter(c => c._orderCount > 0).length;

    let filtered = state.clients;

    // Apply category filter
    const activeFilter = state.activeCrmFilter || 'all';
    if (activeFilter === 'active') {
      filtered = filtered.filter(c => c._hasActiveOrder);
    } else if (activeFilter === 'vip') {
      filtered = filtered.filter(c => c._isVip);
    } else if (activeFilter === 'history') {
      filtered = filtered.filter(c => c._orderCount > 0);
    }

    // Apply text search
    if (query.trim() !== '') {
      const q = query.toLowerCase();
      filtered = filtered.filter(c => 
        (c.nombre && c.nombre.toLowerCase().includes(q)) ||
        (c.salonNegocio && c.salonNegocio.toLowerCase().includes(q)) ||
        (c.telefono && c.telefono.includes(q)) ||
        (c.zonaMaracaibo && c.zonaMaracaibo.toLowerCase().includes(q))
      );
    }

    if (filtered.length === 0) {
      container.innerHTML = `<div style="grid-column: 1/-1; text-align:center; padding:30px; color:var(--text-muted);">No se encontraron clientas registradas bajo este filtro.</div>`;
      return;
    }

    container.innerHTML = filtered.map(c => `
      <div class="kpi-card" style="flex-direction:column; align-items:stretch; gap:10px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <h4 style="font-family:var(--font-serif); font-size:1.1rem; color:var(--ty-primary);">${c.nombre}</h4>
          <span class="status-badge" style="background:#fdf2f6; color:#701a49; border:1px solid var(--border-rose);">${c.nivelFidelidad || 'Manicurista VIP'}</span>
        </div>
        <div style="font-size:0.84rem; color:var(--text-secondary);">
          <div>📱 <strong>WhatsApp:</strong> ${c.telefono}</div>
          ${c.instagram ? `<div>📸 <strong>Instagram:</strong> ${c.instagram}</div>` : ''}
          ${c.salonNegocio ? `<div>🏪 <strong>Salón:</strong> ${c.salonNegocio}</div>` : ''}
          <div>📍 <strong>Zona:</strong> ${c.zonaMaracaibo || 'Maracaibo'}</div>
        </div>
        <div style="background:var(--bg-subtle); padding:8px 12px; border-radius:var(--radius-sm); font-size:0.8rem; display:flex; justify-content:space-between; border:1px solid var(--border-light);">
          <span>Pedidos: <strong>${c.totalPedidos || 1}</strong></span>
          <span>Invertido: <strong>$${(c.totalCompradoUSD || 0).toFixed(2)}</strong></span>
        </div>
        <div style="display:flex; gap:8px;">
          <button class="btn-primary" style="flex:1; justify-content:center; padding:9px 12px; font-size:0.84rem; font-weight:700; background:linear-gradient(135deg, #10b981, #059669); border:none; color:#fff;" data-action="chat-client" data-phone="${c.telefono}" data-name="${c.nombre || 'Manicurista'}">
            📲 Coordinar Pedido / WhatsApp
          </button>
          <button class="btn-action-icon" style="background:#fee2e2; color:#b91c1c; border:1px solid #fca5a5; border-radius:var(--radius-sm); padding:6px 12px; cursor:pointer;" data-action="delete-client" data-id="${c.id || c.telefono}" title="Eliminar clienta del CRM">
            🗑️
          </button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-action="chat-client"]').forEach(btn => {
      btn.addEventListener('click', () => {
        let phone = btn.dataset.phone.replace(/\D/g, '');
        if (!phone.startsWith('58')) phone = '58' + phone.replace(/^0+/, '');
        const clientName = btn.dataset.name || 'Manicurista';
        const msg = `✨ ¡Hola ${clientName}! Te saludamos cordialmente de Tiendas Yolo (Maracaibo). Nos comunicamos para coordinar los detalles de tus pedidos y despachos de insumos para uñas. ¿En qué podemos apoyarte hoy?`;
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank');
      });
    });

    container.querySelectorAll('[data-action="delete-client"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetId = btn.dataset.id;
        if (confirm('¿Deseas eliminar a esta clienta del CRM permanentemente?')) {
          state.clients = state.clients.filter(c => (c.id || c.telefono) !== targetId);
          saveData();
          showToast('Clienta eliminada con éxito del CRM', 'info');
          renderClientsGrid();
        }
      });
    });
  }

  // COTIZACIÓN FORMAL EN MODAL
  function showQuoteModal(quoteData = null) {
    const modal = document.getElementById('modal-quote-viewer');
    if (!modal) return;

    const rate = Number(state.config.rateBCV || 887.30);
    const quoteId = quoteData ? quoteData.id : "COT-" + new Date().getFullYear() + "-" + ("0000" + ((state.quotes ? state.quotes.length : 0) + 1)).slice(-4);
    const dateStr = quoteData ? quoteData.fecha : new Date().toLocaleDateString('es-VE');
    const clientName = quoteData ? quoteData.cliente : "Academia de Uñas";
    const clientPhone = quoteData ? quoteData.telefono : "0414-6553430";
    const clientSalon = quoteData ? (quoteData.salonAcademia || "Studio") : "Salón VIP";
    const subtotalUSD = quoteData ? Number(quoteData.subtotalUSD || quoteData.totalUSD || 0) : 0;
    const items = quoteData ? quoteData.items : [];
    const grandTotalBs = subtotalUSD * rate;

    document.getElementById('print-quote-id').textContent = quoteId;
    document.getElementById('print-quote-date').textContent = dateStr;
    document.getElementById('print-quote-validity').textContent = "7 días hábiles";
    document.getElementById('print-quote-rate').textContent = `Bs. ${rate.toFixed(2)} / $`;
    document.getElementById('print-client-name').textContent = clientName;
    document.getElementById('print-client-phone').textContent = clientPhone;
    document.getElementById('print-client-salon').textContent = clientSalon;
    document.getElementById('print-client-address').textContent = "Maracaibo, Zulia";

    const tbody = document.getElementById('print-quote-items-body');
    tbody.innerHTML = (items || []).map(it => {
      const totalUSD = it.total || (it.qty * it.precio);
      const totalBs = totalUSD * rate;
      return `
        <tr>
          <td>${it.qty}</td>
          <td><strong>${it.nombre}</strong></td>
          <td>$${Number(it.precio).toFixed(2)}</td>
          <td>$${Number(totalUSD).toFixed(2)}</td>
          <td>Bs. ${Number(totalBs).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
        </tr>
      `;
    }).join('');

    document.getElementById('print-quote-subtotal-usd').textContent = `$${subtotalUSD.toFixed(2)}`;
    document.getElementById('print-quote-subtotal-bs').textContent = `Bs. ${grandTotalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    document.getElementById('print-quote-grand-usd').textContent = `$${subtotalUSD.toFixed(2)}`;
    document.getElementById('print-quote-grand-bs').textContent = `Bs. ${grandTotalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    modal.style.display = 'flex';
  }

  // ============================================================================
  // CIERRE DE CAJA DIARIO (REPORTE Z)
  // ============================================================================
  function generateDailyCashReport() {
    const modal = document.getElementById('modal-daily-close-report');
    if (!modal) return;

    const rate = Number(state.config.rateBCV || 887.30);
    const today = new Date().toISOString().split('T')[0];
    const nowTime = new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' });

    // Filtrar movimientos de hoy (o todos si hoy no hay para prueba)
    let todaysMovements = state.finances.filter(f => f.fecha === today);
    if (todaysMovements.length === 0) {
      todaysMovements = state.finances; // Muestra el consolidado disponible
    }

    let cashUSD = 0;
    let pmUSD = 0;
    let binanceUSD = 0;
    let totalSales = 0;
    let totalExpenses = 0;

    todaysMovements.forEach(m => {
      const amt = Number(m.montoUSD || 0);
      if (m.tipo === 'Ingreso') {
        totalSales += amt;
        if (m.cuentaMetodo === 'Efectivo $') cashUSD += amt;
        else if (m.cuentaMetodo === 'Pago Móvil') pmUSD += amt;
        else if (m.cuentaMetodo === 'Binance') binanceUSD += amt;
      } else if (m.tipo === 'Gasto' || m.tipo === 'Costo' || m.tipo === 'Retiro') {
        totalExpenses += amt;
      }
    });

    const netBalanceUSD = totalSales - totalExpenses;
    const netBalanceBs = netBalanceUSD * rate;
    const pmBs = pmUSD * rate;

    document.getElementById('rz-date').textContent = new Date().toLocaleDateString('es-VE');
    document.getElementById('rz-time').textContent = nowTime;
    document.getElementById('rz-rate').textContent = `Bs. ${rate.toFixed(2)} / $`;
    document.getElementById('rz-cash-usd').textContent = `$${cashUSD.toFixed(2)}`;
    document.getElementById('rz-pm-bs').textContent = `Bs. ${pmBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    document.getElementById('rz-pm-usd').textContent = `$${pmUSD.toFixed(2)}`;
    const rzBinanceEl = document.getElementById('rz-binance-usd');
    if (rzBinanceEl) rzBinanceEl.textContent = `$${binanceUSD.toFixed(2)}`;
    document.getElementById('rz-total-sales').textContent = `$${totalSales.toFixed(2)}`;
    document.getElementById('rz-total-expenses').textContent = `$${totalExpenses.toFixed(2)}`;
    document.getElementById('rz-net-balance').textContent = `$${netBalanceUSD.toFixed(2)}`;
    document.getElementById('rz-net-bs').textContent = `Bs. ${netBalanceBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    modal.style.display = 'flex';
  }

  // ============================================================================
  // MOSTRADOR RÁPIDO / POS EXPRESS EN TIENDA FÍSICA
  // ============================================================================
  function openExpressOrderModal() {
    const modal = document.getElementById('modal-express-order');
    const selectProd = document.getElementById('pos-select-product');
    if (!modal || !selectProd) return;

    selectProd.innerHTML = state.products.map(p => `
      <option value="${p.id}" data-price="${p.precioUSD}" data-stock="${p.stockActual}">
        ${p.sku ? `[${p.sku}] ` : ''}${p.nombre} — $${p.precioUSD.toFixed(2)} (Stock: ${p.stockActual})
      </option>
    `).join('');

    updateExpressTotal();
    modal.style.display = 'flex';
  }

  function updateExpressTotal() {
    const selectProd = document.getElementById('pos-select-product');
    const qtyInput = document.getElementById('pos-quantity');
    const totalUsdEl = document.getElementById('pos-total-usd');
    const totalBsEl = document.getElementById('pos-total-bs');
    if (!selectProd || !qtyInput || !totalUsdEl || !totalBsEl) return;

    const opt = selectProd.options[selectProd.selectedIndex];
    const price = opt ? Number(opt.dataset.price || 0) : 0;
    const qty = Math.max(1, Number(qtyInput.value) || 1);
    const rate = Number(state.config.rateBCV || 887.30);

    const totalUSD = price * qty;
    const totalBs = totalUSD * rate;

    totalUsdEl.textContent = `$${totalUSD.toFixed(2)}`;
    totalBsEl.textContent = `Bs. ${totalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function handleProcessExpressOrder(e) {
    e.preventDefault();
    const clientName = document.getElementById('pos-client-name').value.trim();
    const selectProd = document.getElementById('pos-select-product');
    const prodId = selectProd.value;
    const qty = Number(document.getElementById('pos-quantity').value) || 1;
    const method = document.getElementById('pos-payment-method').value;

    const product = state.products.find(p => p.id === prodId);
    if (!product) {
      showToast("Selecciona un insumo válido.", "error");
      return;
    }

    if (product.stockActual < qty) {
      showToast(`Stock insuficiente. Disponible: ${product.stockActual}`, "error");
      return;
    }

    const rate = Number(state.config.rateBCV || 887.30);
    const totalUSD = product.precioUSD * qty;
    const totalBs = totalUSD * rate;
    const orderId = `TY-POS-${Math.floor(Math.random() * 90000 + 10000)}`;
    const today = new Date().toISOString().split('T')[0];

    // Descontar inventario
    product.stockActual -= qty;

    // Crear pedido en estado Entregado
    const expressOrder = {
      id: orderId,
      fecha: today,
      cliente: clientName,
      telefono: "Mostrador",
      tipoEntrega: "Venta Mostrador Tienda",
      direccion: "Tiendas Yolo Maracaibo",
      metodoPago: method,
      referenciaPago: "POS-DIRECTO",
      subtotalUSD: totalUSD,
      costoDeliveryUSD: 0,
      totalUSD: totalUSD,
      totalBs: totalBs,
      estado: "Entregado",
      items: [{
        id: product.id,
        nombre: product.nombre,
        precio: product.precioUSD,
        qty: qty,
        total: totalUSD
      }]
    };
    state.orders.unshift(expressOrder);

    // Ingresar movimiento a Finanzas
    const finEntry = {
      id: `TY-FIN-${("0000" + (state.finances.length + 1)).slice(-4)}`,
      fecha: today,
      tipo: "Ingreso",
      categoria: "Venta Insumos",
      descripcion: `Venta Mostrador #${orderId} (${qty}x ${product.nombre})`,
      cuentaMetodo: method,
      montoUSD: totalUSD,
      montoBs: totalBs,
      idReferencia: orderId,
      notas: "Venta rápida en mostrador"
    };
    state.finances.unshift(finEntry);

    saveState();
    renderAllAdminModules();

    document.getElementById('modal-express-order').style.display = 'none';
    showToast(`¡Venta rápida #${orderId} procesada exitosamente!`, "success");

    if (state.config.sheetsApiUrl) {
      syncWithSheets('save_order', expressOrder);
      syncWithSheets('save_finance_movement', finEntry);
    }
  }

  // ============================================================================
  // FORMULARIO DE PRODUCTO CON SKU ÚNICO
  // ============================================================================
  function openProductModal(prod = null) {
    const modal = document.getElementById('modal-product-entry');
    const form = document.getElementById('form-product-entry');
    const title = document.getElementById('modal-product-title');
    const skuInput = document.getElementById('prod-sku');
    if (!modal || !form) return;

    const delBtn = document.getElementById('btn-delete-product-admin');
    form.reset();
    if (prod) {
      title.textContent = "✏️ Editar Insumo";
      document.getElementById('prod-id').value = prod.id;
      document.getElementById('prod-name').value = prod.nombre;
      document.getElementById('prod-category').value = prod.categoria;
      skuInput.value = prod.sku || generateUniqueProductSKU(prod.categoria, state.products);
      document.getElementById('prod-desc').value = prod.descripcion || '';
      const imgInput = document.getElementById('prod-image-url');
      const imgPrev = document.getElementById('prod-image-preview');
      if (imgInput) imgInput.value = prod.imagenURL || 'logo-yolo.png';
      if (imgPrev) imgPrev.src = prod.imagenURL || 'logo-yolo.png';
      document.getElementById('prod-price-usd').value = prod.precioUSD;
      document.getElementById('prod-cost-usd').value = prod.costoUSD || 0;
      document.getElementById('prod-stock').value = prod.stockActual;
      document.getElementById('prod-stock-min').value = prod.stockMinimo || 5;
      document.getElementById('prod-featured').value = prod.destacado || 'NO';
      if (delBtn) delBtn.style.display = 'inline-block';
    } else {
      title.textContent = "✨ Registrar Nuevo Insumo";
      document.getElementById('prod-id').value = '';
      const initialCat = document.getElementById('prod-category').value || 'Esmaltes y Geles';
      skuInput.value = generateUniqueProductSKU(initialCat, state.products);
      if (delBtn) delBtn.style.display = 'none';
    }

    modal.style.display = 'flex';
  }

  function handleSaveProduct(e) {
    e.preventDefault();
    const id = document.getElementById('prod-id').value;
    const name = document.getElementById('prod-name').value.trim();
    const category = document.getElementById('prod-category').value;
    let sku = document.getElementById('prod-sku').value.trim();
    const desc = document.getElementById('prod-desc').value.trim();
    const price = Number(document.getElementById('prod-price-usd').value);
    const cost = Number(document.getElementById('prod-cost-usd').value);
    const stock = Number(document.getElementById('prod-stock').value);
    const stockMin = Number(document.getElementById('prod-stock-min').value);
    const featured = document.getElementById('prod-featured').value;

    const imgInput = document.getElementById('prod-image-url');
    const imgUrl = (imgInput && imgInput.value.trim()) ? imgInput.value.trim() : 'logo-yolo.png';

    if (!name || isNaN(price)) {
      showToast("Ingresa nombre y precio del insumo.", "error");
      return;
    }

    if (!sku) {
      sku = generateUniqueProductSKU(category, state.products);
    }

    let savedObj = null;

    if (id) {
      const existing = state.products.find(p => p.id === id);
      if (existing) {
        existing.nombre = name;
        existing.categoria = category;
        existing.sku = sku;
        existing.descripcion = desc;
        existing.imagenURL = imgUrl;
        existing.precioUSD = price;
        existing.costoUSD = cost;
        existing.stockActual = stock;
        existing.stockMinimo = stockMin;
        existing.destacado = featured;
        savedObj = existing;
      }
    } else {
      const newId = `TY-PROD-${("000" + (state.products.length + 1)).slice(-3)}`;
      savedObj = {
        id: newId,
        sku: sku,
        nombre: name,
        categoria: category,
        descripcion: desc,
        precioUSD: price,
        costoUSD: cost,
        stockActual: stock,
        stockMinimo: stockMin,
        unidad: "Unidad",
        destacado: featured,
        activo: "SI",
        imagenURL: imgUrl
      };
      state.products.push(savedObj);
    }

    saveState();
    renderInventoryTable();
    if (state.config.sheetsApiUrl && savedObj) {
      syncWithSheets('save_product', savedObj);
    }

    document.getElementById('modal-product-entry').style.display = 'none';
    showToast(`Insumo guardado con SKU único: ${sku}`, "success");
  }

  // ============================================================================
  // REGISTRO DE MOVIMIENTOS FINANCIEROS MANUALES
  // ============================================================================
  function handleSaveFinance(e) {
    e.preventDefault();
    const type = document.getElementById('fin-type').value;
    const category = document.getElementById('fin-category').value;
    const desc = document.getElementById('fin-description').value.trim();
    const account = document.getElementById('fin-account').value;
    const date = document.getElementById('fin-date').value || new Date().toISOString().split('T')[0];
    const amountUSD = Number(document.getElementById('fin-amount-usd').value);
    const rate = Number(state.config.rateBCV || 887.30);
    const amountBs = Number(document.getElementById('fin-amount-bs').value) || (amountUSD * rate);
    const ref = document.getElementById('fin-ref').value.trim();

    if (!desc || isNaN(amountUSD) || amountUSD <= 0) {
      showToast("Ingresa una descripción y monto válido.", "error");
      return;
    }

    // Adjudicación de venta a clienta CRM / WhatsApp
    let assignedClient = null;
    const clientSelectVal = document.getElementById('fin-client-select') ? document.getElementById('fin-client-select').value : '';
    const qName = document.getElementById('fin-quick-name') ? document.getElementById('fin-quick-name').value.trim() : '';
    const qPhone = document.getElementById('fin-quick-phone') ? document.getElementById('fin-quick-phone').value.trim() : '';
    const qSalon = document.getElementById('fin-quick-salon') ? document.getElementById('fin-quick-salon').value.trim() : '';
    const qZone = document.getElementById('fin-quick-zone') ? document.getElementById('fin-quick-zone').value.trim() : '';

    if (qName && qPhone) {
      assignedClient = {
        id: `CLI-${("000" + (state.clients.length + 1)).slice(-3)}`,
        nombre: qName,
        telefono: qPhone,
        salonNegocio: qSalon || 'Estudio de Uñas',
        zonaMaracaibo: qZone || 'Maracaibo',
        nivelFidelidad: '🌟 Manicurista VIP Yolo',
        totalPedidos: 1,
        totalCompradoUSD: amountUSD,
        instagram: ""
      };
      state.clients.push(assignedClient);
      if (state.config.sheetsApiUrl) {
        syncWithSheets('save_client', assignedClient);
      }
    } else if (clientSelectVal) {
      const idx = state.clients.findIndex(c => (c.id || c.telefono) === clientSelectVal);
      if (idx >= 0) {
        state.clients[idx].totalPedidos = (state.clients[idx].totalPedidos || 0) + 1;
        state.clients[idx].totalCompradoUSD = (state.clients[idx].totalCompradoUSD || 0) + amountUSD;
        assignedClient = state.clients[idx];
        if (state.config.sheetsApiUrl) {
          syncWithSheets('save_client', state.clients[idx]);
        }
      }
    }

    const newFinId = `TY-FIN-${("0000" + (state.finances.length + 1)).slice(-4)}`;
    const newEntry = {
      id: newFinId,
      fecha: date,
      tipo: type,
      categoria: category,
      descripcion: desc,
      cuentaMetodo: account,
      montoUSD: amountUSD,
      montoBs: amountBs,
      idReferencia: ref,
      clienteId: assignedClient ? assignedClient.id : null,
      clienteNombre: assignedClient ? assignedClient.nombre : null,
      clienteTelefono: assignedClient ? assignedClient.telefono : null,
      notas: assignedClient ? `Venta manual adjudicada a ${assignedClient.nombre} (${assignedClient.telefono})` : "Registrado manualmente en panel administrativo"
    };

    state.finances.unshift(newEntry);
    saveState();
    renderFinancesTable();
    renderAdminDashboard();
    renderClientsGrid();

    if (state.config.sheetsApiUrl) {
      syncWithSheets('save_finance_movement', newEntry);
    }

    document.getElementById('modal-finance-entry').style.display = 'none';
    showToast(assignedClient ? `✅ Venta adjudicada a ${assignedClient.nombre} con éxito.` : "Movimiento financiero registrado.", "success");
  }

  // ============================================================================
  // REGISTRAR NUEVA CLIENTA EN CRM
  // ============================================================================
  function handleSaveClient(e) {
    e.preventDefault();
    const name = document.getElementById('crm-name').value.trim();
    const phone = document.getElementById('crm-phone').value.trim();
    const salon = document.getElementById('crm-salon').value.trim() || 'Estudio de Uñas';
    const zone = document.getElementById('crm-zone').value.trim() || 'Maracaibo';
    const tier = document.getElementById('crm-tier').value;

    if (!name || !phone) {
      showToast("Ingresa nombre y teléfono de la manicurista.", "error");
      return;
    }

    const newClient = {
      id: `CLI-${("000" + (state.clients.length + 1)).slice(-3)}`,
      nombre: name,
      telefono: phone,
      salonNegocio: salon,
      zonaMaracaibo: zone,
      nivelFidelidad: tier,
      totalPedidos: 1,
      totalCompradoUSD: 0,
      instagram: ""
    };

    state.clients.push(newClient);
    saveState();
    renderClientsGrid();

    document.getElementById('modal-client-entry').style.display = 'none';
    showToast("¡Manicurista agregada al Club VIP!", "success");
  }

  function loadSettingsInputs() {
    const sheetsUrlInput = document.getElementById('cfg-sheets-api-url');
    if (sheetsUrlInput) sheetsUrlInput.value = state.config.sheetsApiUrl || DEFAULT_SHEETS_URL;
    const rateInput = document.getElementById('cfg-rate-bcv');
    if (rateInput) rateInput.value = state.config.rateBCV || 887.30;
    const waInput = document.getElementById('cfg-whatsapp');
    if (waInput) waInput.value = state.config.whatsappNumber || '584146553430';
    const pinInput = document.getElementById('cfg-admin-pin');
    if (pinInput) pinInput.value = state.config.adminPin || '2026';
    const delivKmInput = document.getElementById('cfg-delivery-per-km');
    if (delivKmInput) delivKmInput.value = 0.50;

    const cashDiscInput = document.getElementById('cfg-cash-discount');
    if (cashDiscInput) cashDiscInput.value = state.config.cashDiscountPercent !== undefined ? state.config.cashDiscountPercent : 10;

    const heroBgImgInput = document.getElementById('cfg-hero-bg-img');
    if (heroBgImgInput) heroBgImgInput.value = state.config.heroBgImage || 'hero-banner-shelf.jpg';

    const heroBgOpacityInput = document.getElementById('cfg-hero-bg-opacity');
    if (heroBgOpacityInput) heroBgOpacityInput.value = state.config.heroBgOpacity !== undefined ? state.config.heroBgOpacity : 35;

    // Reglas del Club Manicurista VIP (Dueños)
    if (document.getElementById('cfg-vip-active')) {
      document.getElementById('cfg-vip-active').value = (state.config.vipClubActive !== false) ? 'true' : 'false';
    }
    if (document.getElementById('cfg-vip-min-orders')) {
      document.getElementById('cfg-vip-min-orders').value = state.config.vipMinOrders || 5;
    }
    if (document.getElementById('cfg-vip-discount-percent')) {
      document.getElementById('cfg-vip-discount-percent').value = state.config.vipDiscountPercent || 10;
    }

    // Cuentas de Pago
    try {
      const pmSettings = JSON.parse(localStorage.getItem('ty_payment_settings') || '{}');
      const bankSelect = document.getElementById('cfg-pm-bank');
      if (bankSelect) {
        const savedBank = pmSettings.pmBank || 'Banesco (0134)';
        let found = false;
        for (let opt of bankSelect.options) {
          if (opt.value === savedBank || opt.text.includes(savedBank) || savedBank.includes(opt.value)) {
            bankSelect.value = opt.value;
            found = true;
            break;
          }
        }
        if (!found) bankSelect.value = 'Banesco (0134)';
      }
      if (document.getElementById('cfg-pm-id')) document.getElementById('cfg-pm-id').value = pmSettings.pmId || 'V-28123456';
      if (document.getElementById('cfg-pm-phone')) document.getElementById('cfg-pm-phone').value = pmSettings.pmPhone || '0414-6553430';
      if (document.getElementById('cfg-binance-id')) document.getElementById('cfg-binance-id').value = pmSettings.binanceId || '829140291';
      if (document.getElementById('cfg-binance-email')) document.getElementById('cfg-binance-email').value = pmSettings.binanceEmail || 'pagos@tiendasyolo.com';
      if (document.getElementById('cfg-zelle-email')) document.getElementById('cfg-zelle-email').value = pmSettings.zelleEmail || 'tiendasyolove@gmail.com';
      if (document.getElementById('cfg-cash-notes')) document.getElementById('cfg-cash-notes').value = pmSettings.cashNotes || 'Solo billetes en buen estado sin roturas.';
    } catch(e){}

    // Banners & Textos
    try {
      const bSettings = JSON.parse(localStorage.getItem('ty_banner_settings') || '{}');
      if (document.getElementById('cfg-banner-title')) document.getElementById('cfg-banner-title').value = bSettings.heroTitle || 'Insumos Profesionales para Manicuristas de Alto Nivel';
      if (document.getElementById('cfg-banner-desc')) document.getElementById('cfg-banner-desc').value = bSettings.heroDesc || 'Todo para tu mesa de trabajo: Esmaltes M&Y, Base Rubber, Geles Constructores, Spider Gel, Pinceles Liner y Kits para Principiantes con entrega inmediata en Maracaibo y envíos a toda Venezuela.';
      if (document.getElementById('cfg-banner-quote')) document.getElementById('cfg-banner-quote').value = bSettings.heroQuote || 'Tiendas Yolo® — Maracaibo';
      if (document.getElementById('cfg-top-announcement')) document.getElementById('cfg-top-announcement').value = bSettings.topAnnouncement || '📍 Delivery en Maracaibo con cobro según destino';
    } catch(e){}

    const curVer = localStorage.getItem('ty_system_version') || 'v3.2_Oficial';
    const lblVer = document.getElementById('lbl-system-version-active');
    if (lblVer) lblVer.textContent = `Versión: ${curVer.slice(0, 12)}`;
  }

  // ============================================================================
  // EXPORTACIONES CSV
  // ============================================================================
  function exportToCSV(filename, rows) {
    let csvFile = '\uFEFF';
    for (let i = 0; i < rows.length; i++) {
      let line = rows[i].map(val => {
        let str = val === null || val === undefined ? '' : String(val);
        return '"' + str.replace(/"/g, '""') + '"';
      }).join(',');
      csvFile += line + '\n';
    }

    let blob = new Blob([csvFile], { type: 'text/csv;charset=utf-8;' });
    let link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
  }

  // ============================================================================
  // TOASTS
  // ============================================================================
  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-notification-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast-msg ${type}`;
    let icon = type === 'success' ? '✅' : (type === 'error' ? '⚠️' : 'ℹ️');
    toast.innerHTML = `<span>${icon}</span> <span>${message}</span>`;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 3500);
  }

  // ============================================================================
  // EVENTOS Y PESTAÑAS
  // ============================================================================
  function setupEventListeners() {
    // PIN Lock
    const btnUnlock = document.getElementById('btn-unlock-pin');
    if (btnUnlock) btnUnlock.addEventListener('click', handleUnlock);

    const pinInput = document.getElementById('input-admin-pin');
    if (pinInput) {
      pinInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleUnlock();
      });
    }

    const btnLockSession = document.getElementById('btn-lock-session');
    if (btnLockSession) btnLockSession.addEventListener('click', handleLockSession);

    // Header Controls Luxury
    const btnFastOrder = document.getElementById('btn-topbar-fast-order');
    if (btnFastOrder) btnFastOrder.addEventListener('click', openExpressOrderModal);

    const btnReportZ = document.getElementById('btn-topbar-report-z');
    if (btnReportZ) btnReportZ.addEventListener('click', generateDailyCashReport);

    const btnOpenReportZ = document.getElementById('btn-open-report-z');
    if (btnOpenReportZ) btnOpenReportZ.addEventListener('click', generateDailyCashReport);

    const btnTopbarGuide = document.getElementById('btn-topbar-guide');
    if (btnTopbarGuide) {
      btnTopbarGuide.addEventListener('click', () => {
        const guideTabBtn = document.querySelector('[data-tab="admin-guide"]');
        if (guideTabBtn) guideTabBtn.click();
      });
    }

    const topbarBcvPill = document.getElementById('topbar-bcv-pill');
    if (topbarBcvPill) {
      topbarBcvPill.addEventListener('click', () => fetchLiveBcvRateAdmin(true));
    }

    const topbarCloudPill = document.getElementById('topbar-cloud-pill');
    if (topbarCloudPill) {
      topbarCloudPill.addEventListener('click', () => {
        syncWithSheets('ping');
      });
    }

    // Modo Oscuro
    const btnTheme = document.getElementById('btn-toggle-theme');
    if (btnTheme) {
      btnTheme.addEventListener('click', () => {
        const isDark = document.body.classList.toggle('theme-dark');
        document.documentElement.classList.toggle('theme-dark', isDark);
        localStorage.setItem('TY_THEME', isDark ? 'dark' : 'light');
      });
    }

    if (localStorage.getItem('TY_THEME') === 'dark') {
      document.body.classList.add('theme-dark');
      document.documentElement.classList.add('theme-dark');
    }

    // Tabs
    document.querySelectorAll('.admin-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        document.querySelectorAll('.admin-tab-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        document.querySelectorAll('.admin-subtab-content').forEach(p => p.style.display = 'none');
        const activeP = document.getElementById(`subtab-${tab}`);
        if (activeP) activeP.style.display = 'block';

        if (tab === 'admin-dashboard') renderAdminDashboard();
        if (tab === 'admin-orders') renderAdminOrders();
        if (tab === 'admin-quotes') renderAdminQuotes();
        if (tab === 'admin-finances') renderFinancesTable();
        if (tab === 'admin-inventory') renderInventoryTable();
        if (tab === 'admin-clients') renderClientsGrid();
        if (tab === 'admin-settings') loadSettingsInputs();
      });
    });

    // Filtros de Pedidos
    document.querySelectorAll('[data-order-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-order-filter]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderAdminOrders(btn.dataset.orderFilter);
      });
    });

    // Filtros de Período Contable en Finanzas
    document.querySelectorAll('.btn-filter-date').forEach(btn => {
      btn.addEventListener('click', () => {
        const period = btn.dataset.period;
        document.querySelectorAll('.btn-filter-date').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.financeDatePeriod = period;

        const customBox = document.getElementById('finance-custom-range-inputs');
        if (customBox) {
          customBox.style.display = period === 'custom' ? 'flex' : 'none';
        }

        if (period !== 'custom') {
          renderFinancesTable();
        }
      });
    });

    const btnApplyCustom = document.getElementById('btn-apply-custom-range');
    if (btnApplyCustom) {
      btnApplyCustom.addEventListener('click', () => {
        const from = document.getElementById('fin-range-from').value;
        const to = document.getElementById('fin-range-to').value;
        if (!from || !to) {
          showToast("Selecciona las fechas 'Desde' y 'Hasta'.", "warning");
          return;
        }
        state.financeCustomFrom = from;
        state.financeCustomTo = to;
        renderFinancesTable();
        showToast(`Período contable filtrado: ${from} al ${to}`, "info");
      });
    }

    // Modales Cerrar
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => {
        const m = document.getElementById(btn.dataset.closeModal);
        if (m) m.style.display = 'none';
      });
    });

    // Mostrador Rápido
    const formExpress = document.getElementById('form-express-order');
    if (formExpress) formExpress.addEventListener('submit', handleProcessExpressOrder);

    const selProd = document.getElementById('pos-select-product');
    if (selProd) selProd.addEventListener('change', updateExpressTotal);
    const qtyProd = document.getElementById('pos-quantity');
    if (qtyProd) qtyProd.addEventListener('input', updateExpressTotal);

    // Formularios
    const btnNewProd = document.getElementById('btn-new-product');
    if (btnNewProd) btnNewProd.addEventListener('click', () => openProductModal(null));

    const formProd = document.getElementById('form-product-entry');
    if (formProd) formProd.addEventListener('submit', handleSaveProduct);

    // Eliminar insumo desde el modal de Inventario (local + nube + foto en Drive)
    const btnDelProdAdmin = document.getElementById('btn-delete-product-admin');
    if (btnDelProdAdmin) {
      btnDelProdAdmin.addEventListener('click', async () => {
        const prodId = document.getElementById('prod-id').value;
        const prod = state.products.find(p => p.id === prodId);
        if (!prod) return;
        if (!confirm(`¿Seguro que deseas eliminar "${prod.nombre}"? También se eliminará su foto en Google Drive.`)) return;
        state.products = state.products.filter(p => p.id !== prodId);
        saveState();
        renderInventoryTable();
        document.getElementById('modal-product-entry').style.display = 'none';
        const res = await syncWithSheets('delete_product', { id: prodId });
        if (res && res.success) {
          showToast('☁️ Insumo y foto eliminados de la nube.', 'success');
        } else {
          showToast('🗑️ Insumo eliminado localmente.', 'info');
        }
      });
    }

    // Subida directa de foto a Google Drive desde el modal de Inventario
    const prodFileAdmin = document.getElementById('prod-file-upload-admin');
    if (prodFileAdmin) {
      prodFileAdmin.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const imgInput = document.getElementById('prod-image-url');
        const imgPrev = document.getElementById('prod-image-preview');
        const statusEl = document.getElementById('prod-upload-status');
        const oldUrl = imgInput ? imgInput.value.trim() : '';
        const prodId = document.getElementById('prod-id') ? document.getElementById('prod-id').value : '';
        if (statusEl) statusEl.textContent = '☁️ Subiendo a Google Drive...';
        compressImageAdmin(file, async (dataUrl) => {
          if (imgPrev) imgPrev.src = dataUrl;
          const res = await syncWithSheets('upload_photo', {
            base64: dataUrl,
            fileName: file.name || 'insumo.jpg',
            subfolder: 'productos',
            oldUrl: oldUrl,
            productId: prodId
          });
          if (res && res.success && res.data && res.data.url) {
            if (imgInput) imgInput.value = res.data.url;
            if (imgPrev) imgPrev.src = res.data.url;
            if (statusEl) statusEl.textContent = '✅ Foto guardada en Google Drive';
            showToast('☁️ Foto subida a Google Drive. Presiona "Guardar Insumo".', 'success');
          } else {
            if (imgInput) imgInput.value = dataUrl;
            if (statusEl) statusEl.textContent = '⚠️ Solo local (actualiza Code.gs para Drive)';
            showToast('⚠️ Actualiza Code.gs en Apps Script para activar subida a Drive.', 'info');
          }
        });
      });
    }

    // Regenerar SKU automático al cambiar categoría si es nuevo producto
    const catSelect = document.getElementById('prod-category');
    if (catSelect) {
      catSelect.addEventListener('change', () => {
        const prodId = document.getElementById('prod-id').value;
        if (!prodId) {
          const skuInput = document.getElementById('prod-sku');
          if (skuInput) skuInput.value = generateUniqueProductSKU(catSelect.value, state.products);
        }
      });
    }

    // Modal Cliente CRM
    const btnNewClient = document.getElementById('btn-new-client-crm');
    if (btnNewClient) {
      btnNewClient.addEventListener('click', () => {
        const form = document.getElementById('form-client-entry');
        if (form) form.reset();
        document.getElementById('modal-client-entry').style.display = 'flex';
      });
    }
    const formClient = document.getElementById('form-client-entry');
    if (formClient) formClient.addEventListener('submit', handleSaveClient);

    function populateFinanceClientSelect() {
      const sel = document.getElementById('fin-client-select');
      if (!sel) return;
      sel.innerHTML = '<option value="">-- Venta General / Mostrador (Sin adjudicar) --</option>';
      (state.clients || []).forEach(c => {
        const opt = document.createElement('option');
        opt.value = c.id || c.telefono;
        const salon = c.salonNegocio && c.salonNegocio !== 'Particular' ? ` [${c.salonNegocio}]` : '';
        opt.textContent = `${c.nombre || 'Clienta'} (${c.telefono || 'Sin tlf'})${salon} - ${c.zonaMaracaibo || 'Maracaibo'}`;
        sel.appendChild(opt);
      });
      const formBox = document.getElementById('fin-quick-client-form');
      if (formBox) formBox.style.display = 'none';
      const qName = document.getElementById('fin-quick-name');
      if (qName) qName.value = '';
      const qPhone = document.getElementById('fin-quick-phone');
      if (qPhone) qPhone.value = '';
      const qSalon = document.getElementById('fin-quick-salon');
      if (qSalon) qSalon.value = '';
      const qZone = document.getElementById('fin-quick-zone');
      if (qZone) qZone.value = '';
    }

    // Finanzas Modal
    const btnNewFin = document.getElementById('btn-new-finance-entry');
    if (btnNewFin) {
      btnNewFin.addEventListener('click', () => {
        const form = document.getElementById('form-finance-entry');
        if (form) form.reset();
        document.getElementById('fin-date').value = new Date().toISOString().split('T')[0];
        populateFinanceClientSelect();
        const clientSec = document.getElementById('fin-client-section');
        if (clientSec) clientSec.style.display = 'block';
        document.getElementById('modal-finance-entry').style.display = 'flex';
      });
    }

    const btnDashNewMov = document.getElementById('btn-dash-new-movement');
    if (btnDashNewMov) {
      btnDashNewMov.addEventListener('click', () => {
        const form = document.getElementById('form-finance-entry');
        if (form) form.reset();
        document.getElementById('fin-date').value = new Date().toISOString().split('T')[0];
        populateFinanceClientSelect();
        const clientSec = document.getElementById('fin-client-section');
        if (clientSec) clientSec.style.display = 'block';
        document.getElementById('modal-finance-entry').style.display = 'flex';
      });
    }

    const btnToggleQuick = document.getElementById('btn-toggle-quick-client');
    if (btnToggleQuick) {
      btnToggleQuick.addEventListener('click', () => {
        const formBox = document.getElementById('fin-quick-client-form');
        if (formBox) {
          formBox.style.display = formBox.style.display === 'none' ? 'block' : 'none';
        }
      });
    }

    const finTypeSel = document.getElementById('fin-type');
    if (finTypeSel) {
      finTypeSel.addEventListener('change', (e) => {
        const clientSec = document.getElementById('fin-client-section');
        if (clientSec) {
          clientSec.style.display = e.target.value === 'Ingreso' ? 'block' : 'none';
        }
      });
    }

    const formFin = document.getElementById('form-finance-entry');
    if (formFin) formFin.addEventListener('submit', handleSaveFinance);

    const finAmountUsdInput = document.getElementById('fin-amount-usd');
    if (finAmountUsdInput) {
      finAmountUsdInput.addEventListener('input', (e) => {
        const val = Number(e.target.value) || 0;
        const rate = Number(state.config.rateBCV || 887.30);
        const finAmountBs = document.getElementById('fin-amount-bs');
        if (finAmountBs) finAmountBs.value = (val * rate).toFixed(2);
      });
    }

    // Búsquedas
    const finSearch = document.getElementById('finances-search-input');
    if (finSearch) finSearch.addEventListener('input', (e) => renderFinancesTable(e.target.value));

    const invSearch = document.getElementById('inv-search-input');
    if (invSearch) invSearch.addEventListener('input', (e) => renderInventoryTable(e.target.value));

    const clientSearch = document.getElementById('clients-search-input');
    if (clientSearch) clientSearch.addEventListener('input', (e) => renderClientsGrid(e.target.value));

    const quoteSearch = document.getElementById('quotes-search-input');
    if (quoteSearch) quoteSearch.addEventListener('input', (e) => renderAdminQuotes(e.target.value));

    // Impresión Cotizaciones
    const btnPrintQuote = document.getElementById('btn-print-quote');
    if (btnPrintQuote) btnPrintQuote.addEventListener('click', () => window.print());

    const btnQuoteSendWa = document.getElementById('btn-quote-send-wa');
    if (btnQuoteSendWa) {
      btnQuoteSendWa.addEventListener('click', () => {
        const qId = document.getElementById('print-quote-id').textContent;
        const cName = document.getElementById('print-client-name').textContent;
        const tUSD = document.getElementById('print-quote-grand-usd').textContent;
        const text = encodeURIComponent(`✨ *TIENDAS YOLO® — COTIZACIÓN FORMAL*\n📄 *ID:* ${qId}\n👤 *Cliente:* ${cName}\n💎 *TOTAL:* ${tUSD}\n_Validez: 7 días continuos. Delivery en Maracaibo según dirección de entrega._`);
        window.open(`https://wa.me/?text=${text}`, '_blank');
      });
    }

    // Impresión y WhatsApp Reporte Z (Exclusivo Ticket Limpio)
    const btnPrintZ = document.getElementById('btn-print-report-z');
    if (btnPrintZ) {
      btnPrintZ.addEventListener('click', () => {
        document.body.classList.add('printing-report-z-only');
        window.print();
        window.addEventListener('afterprint', () => {
          document.body.classList.remove('printing-report-z-only');
        }, { once: true });
        setTimeout(() => {
          document.body.classList.remove('printing-report-z-only');
        }, 2000);
      });
    }

    const btnSendZWa = document.getElementById('btn-send-report-z-wa');
    if (btnSendZWa) {
      btnSendZWa.addEventListener('click', () => {
        const rzDate = document.getElementById('rz-date').textContent;
        const rzCash = document.getElementById('rz-cash-usd').textContent;
        const rzPmBs = document.getElementById('rz-pm-bs').textContent;
        const rzPmUsd = document.getElementById('rz-pm-usd').textContent;
        const rzBinance = document.getElementById('rz-binance-usd') ? document.getElementById('rz-binance-usd').textContent : '$0.00';
        const rzSales = document.getElementById('rz-total-sales').textContent;
        const rzExp = document.getElementById('rz-total-expenses').textContent;
        const rzNet = document.getElementById('rz-net-balance').textContent;

        const text = encodeURIComponent(
          `🧾 *TIENDAS YOLO® — CIERRE DE CAJA (REPORTE Z)*\n` +
          `📅 *Fecha:* ${rzDate}\n\n` +
          `💵 *Efectivo $:* ${rzCash}\n` +
          `📲 *Pago Móvil Bs:* ${rzPmBs} (${rzPmUsd})\n` +
          `🟡 *Binance Pay ($):* ${rzBinance}\n\n` +
          `📈 *Total Ventas:* ${rzSales}\n` +
          `📤 *Total Gastos:* ${rzExp}\n` +
          `💰 *Saldo Neto:* ${rzNet}\n\n` +
          `_Cierre verificado conforme · Tiendas Yolo Maracaibo_ ✨`
        );
        window.open(`https://wa.me/?text=${text}`, '_blank');
      });
    }

    // Config Sheets
    const btnSaveSheets = document.getElementById('btn-save-sheets-config');
    if (btnSaveSheets) {
      btnSaveSheets.addEventListener('click', () => {
        const url = document.getElementById('cfg-sheets-api-url').value.trim();
        state.config.sheetsApiUrl = url || DEFAULT_SHEETS_URL;
        saveState();
        updateCloudIndicator();
        showToast("URL de Google Sheets guardada permanentemente.", "success");
      });
    }

    const btnTestSheets = document.getElementById('btn-test-sheets-connection');
    if (btnTestSheets) {
      btnTestSheets.addEventListener('click', async () => {
        const res = await syncWithSheets('ping');
        const box = document.getElementById('cloud-sync-logs');
        if (box) {
          if (res.success && res.data) {
            const driveMsg = res.data.driveReady
              ? ` · 📁 Google Drive Fotos: <a href="${res.data.photosFolderUrl}" target="_blank" style="color:var(--ty-primary-dark); font-weight:700;">Carpeta Activa</a>`
              : ' · ⚠️ Falta actualizar Code.gs v2 para fotos en Google Drive';
            box.innerHTML = `🟢 <strong>Conexión exitosa (v${res.data.storageVersion || 1}):</strong> Backend de Tiendas Yolo respondió OK a las ${new Date().toLocaleTimeString()}${driveMsg}.`;
          } else {
            box.innerHTML = `⚠️ <strong>Respuesta:</strong> ${res.error || res.message || 'Verificada'}`;
          }
        }
      });
    }

    const btnForceSync = document.getElementById('btn-force-cloud-sync');
    if (btnForceSync) {
      btnForceSync.addEventListener('click', async () => {
        const res = await syncWithSheets('get_all_data');
        if (res.success && res.data) {
          if (Array.isArray(res.data.inventario) && res.data.inventario.length > 0) {
            state.products = res.data.inventario.map(normalizeSheetProduct).filter(Boolean);
          }
          if (Array.isArray(res.data.pedidos) && res.data.pedidos.length > 0) state.orders = res.data.pedidos;
          if (Array.isArray(res.data.finanzas) && res.data.finanzas.length > 0) state.finances = res.data.finanzas;
          saveState();
          renderAllAdminModules();
          showToast("☁️ ¡Base de datos traída desde Google Sheets + Drive!", "success");
        }
      });
    }

    const btnPushInvCloud = document.getElementById('btn-push-inventory-cloud');
    if (btnPushInvCloud) {
      btnPushInvCloud.addEventListener('click', async () => {
        if (!state.products || state.products.length === 0) {
          showToast("No hay productos locales para subir.", "info");
          return;
        }
        if (!confirm(`¿Subir los ${state.products.length} productos locales a Google Sheets (reemplazando la hoja Inventario actual)?`)) return;
        const res = await syncWithSheets('bulk_sync_inventory', { products: state.products });
        if (res && res.success && res.data) {
          if (Array.isArray(res.data.inventario)) {
            state.products = res.data.inventario;
            saveState();
            renderInventoryTable();
          }
          showToast(`☁️ ¡${res.data.count || state.products.length} insumos respaldados en Google Sheets + Drive!`, "success");
        } else {
          showToast("⚠️ Actualiza primero Code.gs v2 en Apps Script para habilitar el respaldo masivo.", "error");
        }
      });
    }

    const btnSaveComm = document.getElementById('btn-save-commercial-config');
    if (btnSaveComm) {
      btnSaveComm.addEventListener('click', () => {
        const newRate = Number(document.getElementById('cfg-rate-bcv').value);
        if (newRate > 0) {
          state.config.rateBCV = newRate;
          state.config.isManualRate = true;
          const topRateEl = document.getElementById('topbar-bcv-rate');
          if (topRateEl) topRateEl.textContent = `Bs. ${newRate.toFixed(2)}`;
        }
        state.config.whatsappNumber = document.getElementById('cfg-whatsapp').value.trim();
        state.config.adminPin = document.getElementById('cfg-admin-pin').value.trim() || '2026';
        state.config.deliveryPerKm = 0.50;
        const cashDiscVal = parseFloat(document.getElementById('cfg-cash-discount').value);
        state.config.cashDiscountPercent = !isNaN(cashDiscVal) ? cashDiscVal : 10;
        const heroBgImg = document.getElementById('cfg-hero-bg-img') ? document.getElementById('cfg-hero-bg-img').value.trim() : 'hero-banner-shelf.jpg';
        state.config.heroBgImage = heroBgImg || 'hero-banner-shelf.jpg';
        const heroOpacityVal = document.getElementById('cfg-hero-bg-opacity') ? parseInt(document.getElementById('cfg-hero-bg-opacity').value, 10) : 35;
        state.config.heroBgOpacity = !isNaN(heroOpacityVal) ? heroOpacityVal : 35;
        saveState();
        renderAdminDashboard();
        renderAllAdminModules();
        syncWithSheets('update_config', { key: 'rateBCV', value: state.config.rateBCV });
        syncWithSheets('update_config', { key: 'cashDiscountPercent', value: state.config.cashDiscountPercent });
        showToast("💾 Parámetros, banner y descuento en divisas actualizados con éxito.", "success");
      });
    }

    // Guardar Reglas del Club Manicurista VIP (Dueños)
    const btnSaveVip = document.getElementById('btn-save-vip-config');
    if (btnSaveVip) {
      btnSaveVip.addEventListener('click', () => {
        const vipActive = document.getElementById('cfg-vip-active').value === 'true';
        const vipMinOrders = parseInt(document.getElementById('cfg-vip-min-orders').value, 10) || 5;
        const vipDiscountPercent = parseFloat(document.getElementById('cfg-vip-discount-percent').value) || 10;

        state.config.vipClubActive = vipActive;
        state.config.vipMinOrders = vipMinOrders;
        state.config.vipDiscountPercent = vipDiscountPercent;
        saveState();
        showToast("👑 Reglas del Club Manicurista VIP guardadas con éxito.", "success");
      });
    }

    // Controladores del Visor de Comprobante de Pago
    const closeVoucherBtn = document.getElementById('btn-close-voucher-viewer');
    const closeVoucherModalBtn = document.getElementById('btn-close-voucher-modal');
    const voucherModal = document.getElementById('modal-voucher-viewer');
    if (closeVoucherBtn && voucherModal) {
      closeVoucherBtn.addEventListener('click', () => { voucherModal.style.display = 'none'; });
    }
    if (closeVoucherModalBtn && voucherModal) {
      closeVoucherModalBtn.addEventListener('click', () => { voucherModal.style.display = 'none'; });
    }
    if (voucherModal) {
      voucherModal.addEventListener('click', (e) => {
        if (e.target === voucherModal) voucherModal.style.display = 'none';
      });
    }

    // Exportaciones CSV
    const btnExpOrders = document.getElementById('btn-export-orders-csv');
    if (btnExpOrders) {
      btnExpOrders.addEventListener('click', () => {
        const rows = [["ID", "Fecha", "Cliente", "Telefono", "Tipo Entrega", "Metodo Pago", "Total USD", "Total Bs", "Estado"]].concat(
          state.orders.map(o => [o.id, o.fecha, o.cliente, o.telefono, o.tipoEntrega, o.metodoPago, o.totalUSD, o.totalBs, o.estado])
        );
        exportToCSV("Tiendas_Yolo_Pedidos.csv", rows);
      });
    }

    const btnExpFin = document.getElementById('btn-export-finances-csv');
    if (btnExpFin) {
      btnExpFin.addEventListener('click', () => {
        const rows = [["ID", "Fecha", "Tipo", "Categoria", "Descripcion", "Cuenta", "Monto USD", "Monto Bs"]].concat(
          state.finances.map(f => [f.id, f.fecha, f.tipo, f.categoria, f.descripcion, f.cuentaMetodo, f.montoUSD, f.montoBs])
        );
        exportToCSV("Tiendas_Yolo_Finanzas.csv", rows);
      });
    }

    const btnExpInv = document.getElementById('btn-export-inventory-csv');
    if (btnExpInv) {
      btnExpInv.addEventListener('click', () => {
        const rows = [["ID", "SKU", "Nombre", "Categoria", "Precio USD", "Costo USD", "Stock Actual"]].concat(
          state.products.map(p => [p.id, p.sku, p.nombre, p.categoria, p.precioUSD, p.costoUSD, p.stockActual])
        );
        exportToCSV("Tiendas_Yolo_Inventario.csv", rows);
      });
    }

    // Backup JSON
    const btnDlBackup = document.getElementById('btn-download-backup-json');
    if (btnDlBackup) {
      btnDlBackup.addEventListener('click', () => {
        const jsonStr = "data:text/json;charset=utf-8," + encodeURIComponent(localStorage.getItem(STORAGE_KEY) || "{}");
        const a = document.createElement('a');
        a.href = jsonStr;
        a.download = `Tiendas_Yolo_Backup_${new Date().toISOString().split('T')[0]}.json`;
        a.click();
      });
    }

    const inputRestore = document.getElementById('input-restore-backup-json');
    if (inputRestore) {
      inputRestore.addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) {
          const reader = new FileReader();
          reader.onload = function(evt) {
            try {
              const parsed = JSON.parse(evt.target.result);
              if (parsed.products) {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
                loadState();
                renderAllAdminModules();
                showToast("Copia de seguridad restaurada exitosamente.", "success");
              }
            } catch (err) {
              showToast("Error al procesar archivo JSON.", "error");
            }
          };
          reader.readAsText(file);
        }
      });
    }

    // Botón nueva cotización en modal
    // =========================================================================
    // CREADOR INTERACTIVO DE COTIZACIONES PRO & SIMULADOR DE MÁRGENES
    // =========================================================================
    let currentQuoteItems = [];

    function recalculateQuoteBuilderTotals() {
      const discountPct = Number(document.getElementById('qb-discount-pct') ? document.getElementById('qb-discount-pct').value : 0) || 0;
      const rate = Number(state.config.rateBCV || 887.30);

      const totalSelling = currentQuoteItems.reduce((sum, item) => sum + (item.precio * item.qty), 0);
      const totalCost = currentQuoteItems.reduce((sum, item) => sum + (item.costo * item.qty), 0);
      const discountAmount = totalSelling * (discountPct / 100);
      const finalSellingUSD = Math.max(0, totalSelling - discountAmount);
      const netProfitUSD = finalSellingUSD - totalCost;
      const marginPct = finalSellingUSD > 0 ? ((netProfitUSD / finalSellingUSD) * 100).toFixed(1) : 0;

      const elTotalUSD = document.getElementById('qb-total-usd');
      if (elTotalUSD) elTotalUSD.textContent = `$${finalSellingUSD.toFixed(2)}`;
      const elTotalBs = document.getElementById('qb-total-bs');
      if (elTotalBs) elTotalBs.textContent = `Bs. ${(finalSellingUSD * rate).toLocaleString('es-VE', {minimumFractionDigits: 2})}`;
      const elCostUSD = document.getElementById('qb-cost-usd');
      if (elCostUSD) elCostUSD.textContent = `$${totalCost.toFixed(2)}`;
      const elProfitUSD = document.getElementById('qb-profit-usd');
      if (elProfitUSD) elProfitUSD.textContent = `${netProfitUSD >= 0 ? '+' : ''}$${netProfitUSD.toFixed(2)}`;
      const elProfitBs = document.getElementById('qb-profit-bs');
      if (elProfitBs) elProfitBs.textContent = `Bs. ${(netProfitUSD * rate).toLocaleString('es-VE', {minimumFractionDigits: 2})}`;
      const elMarginPct = document.getElementById('qb-margin-pct');
      if (elMarginPct) elMarginPct.textContent = `${marginPct}%`;
    }

    function renderQuoteBuilderItemsTable() {
      const tbody = document.getElementById('qb-items-tbody');
      if (!tbody) return;

      if (currentQuoteItems.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:14px;">No hay insumos añadidos a la cotización aún.</td></tr>`;
        recalculateQuoteBuilderTotals();
        return;
      }

      tbody.innerHTML = currentQuoteItems.map((item, idx) => {
        const itemSelling = item.precio * item.qty;
        const itemCost = item.costo * item.qty;
        const itemProfit = itemSelling - itemCost;
        return `
          <tr>
            <td><strong>${item.nombre}</strong></td>
            <td>${item.qty}</td>
            <td>$${item.costo.toFixed(2)}</td>
            <td>$${item.precio.toFixed(2)}</td>
            <td><strong>$${itemSelling.toFixed(2)}</strong></td>
            <td><strong style="color:${itemProfit >= 0 ? '#10b981' : '#ef4444'};">+$${itemProfit.toFixed(2)}</strong></td>
            <td>
              <button type="button" class="btn-micro" data-qb-remove="${idx}" style="color:#ef4444; border-color:rgba(239,68,68,0.3);" title="Quitar insumo">✕</button>
            </td>
          </tr>
        `;
      }).join('');

      tbody.querySelectorAll('[data-qb-remove]').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.qbRemove);
          currentQuoteItems.splice(idx, 1);
          renderQuoteBuilderItemsTable();
        });
      });

      recalculateQuoteBuilderTotals();
    }

    const btnQuoteBuilder = document.getElementById('btn-open-quote-builder');
    if (btnQuoteBuilder) {
      btnQuoteBuilder.addEventListener('click', () => {
        currentQuoteItems = [];
        const form = document.getElementById('form-create-quote');
        if (form) form.reset();

        // Populate select with active products
        const selectProd = document.getElementById('qb-select-product');
        if (selectProd) {
          selectProd.innerHTML = state.products.map(p => 
            `<option value="${p.id}" data-name="${p.nombre}" data-price="${p.precioUSD}" data-cost="${p.costoUSD || 0}">${p.nombre} - $${p.precioUSD.toFixed(2)} (Costo: $${(p.costoUSD || 0).toFixed(2)})</option>`
          ).join('');
        }

        renderQuoteBuilderItemsTable();
        const m = document.getElementById('modal-quote-builder');
        if (m) m.style.display = 'flex';
      });
    }

    const btnQbAdd = document.getElementById('btn-qb-add-item');
    if (btnQbAdd) {
      btnQbAdd.addEventListener('click', () => {
        const selectProd = document.getElementById('qb-select-product');
        const qtyInput = document.getElementById('qb-add-qty');
        if (!selectProd || !qtyInput) return;

        const selOption = selectProd.selectedOptions[0];
        if (!selOption) return;

        const pId = selectProd.value;
        const pName = selOption.dataset.name || selOption.textContent;
        const pPrice = Number(selOption.dataset.price) || 0;
        const pCost = Number(selOption.dataset.cost) || 0;
        const qty = Math.max(1, Number(qtyInput.value) || 1);

        const existing = currentQuoteItems.find(i => i.id === pId);
        if (existing) {
          existing.qty += qty;
        } else {
          currentQuoteItems.push({
            id: pId,
            nombre: pName,
            precio: pPrice,
            costo: pCost,
            qty: qty
          });
        }

        qtyInput.value = 1;
        renderQuoteBuilderItemsTable();
      });
    }

    const qbDiscountInput = document.getElementById('qb-discount-pct');
    if (qbDiscountInput) {
      qbDiscountInput.addEventListener('input', recalculateQuoteBuilderTotals);
    }

    const formCreateQuote = document.getElementById('form-create-quote');
    if (formCreateQuote) {
      formCreateQuote.addEventListener('submit', (e) => {
        e.preventDefault();
        if (currentQuoteItems.length === 0) {
          alert('Por favor agrega al menos un insumo a la cotización.');
          return;
        }

        const clientName = document.getElementById('qb-client-name').value.trim();
        const clientPhone = document.getElementById('qb-client-phone').value.trim();
        const clientZone = document.getElementById('qb-client-zone').value.trim() || 'Maracaibo';
        const discountPct = Number(document.getElementById('qb-discount-pct').value || 0);

        const totalSelling = currentQuoteItems.reduce((s, i) => s + (i.precio * i.qty), 0);
        const totalCost = currentQuoteItems.reduce((s, i) => s + (i.costo * i.qty), 0);
        const finalTotalUSD = Math.max(0, totalSelling - (totalSelling * (discountPct / 100)));
        const netProfitUSD = finalTotalUSD - totalCost;
        const marginPct = finalTotalUSD > 0 ? ((netProfitUSD / finalTotalUSD) * 100).toFixed(1) : 0;

        const quoteObj = {
          id: 'COT-' + (state.quotes.length + 1).toString().padStart(4, '0'),
          fecha: new Date().toLocaleDateString('es-VE'),
          cliente: clientName,
          telefono: clientPhone,
          salonAcademia: clientZone,
          descuentoPct: discountPct,
          items: currentQuoteItems.map(i => ({
            nombre: i.nombre,
            qty: i.qty,
            precio: i.precio,
            costo: i.costo,
            total: i.precio * i.qty
          })),
          subtotalUSD: totalSelling,
          totalUSD: finalTotalUSD,
          costUSD: totalCost,
          profitUSD: netProfitUSD,
          marginPct: marginPct
        };

        state.quotes.unshift(quoteObj);
        saveState();
        renderAdminQuotes();

        document.getElementById('modal-quote-builder').style.display = 'none';
        showQuoteModal(quoteObj);
        showToast('✅ Cotización generada con margen calculado.');
      });
    }

    // =========================================================================
    // FILTROS CRM DE MANICURISTAS
    // =========================================================================
    document.querySelectorAll('[data-crm-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-crm-filter]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        state.activeCrmFilter = btn.dataset.crmFilter;
        renderClientsGrid(document.getElementById('clients-search-input') ? document.getElementById('clients-search-input').value : '');
      });
    });

    // =========================================================================
    // GUARDAR CUENTAS DE PAGO & TEXTOS DE BANNERS
    // =========================================================================
    const btnSavePayments = document.getElementById('btn-save-payments-config');
    if (btnSavePayments) {
      btnSavePayments.addEventListener('click', () => {
        const paymentSettings = {
          pmBank: document.getElementById('cfg-pm-bank') ? document.getElementById('cfg-pm-bank').value.trim() : 'Banesco (0134)',
          pmId: document.getElementById('cfg-pm-id') ? document.getElementById('cfg-pm-id').value.trim() : 'V-28123456',
          pmPhone: document.getElementById('cfg-pm-phone') ? document.getElementById('cfg-pm-phone').value.trim() : '0414-6553430',
          binanceId: document.getElementById('cfg-binance-id') ? document.getElementById('cfg-binance-id').value.trim() : '829140291',
          binanceEmail: document.getElementById('cfg-binance-email') ? document.getElementById('cfg-binance-email').value.trim() : 'pagos@tiendasyolo.com',
          zelleEmail: document.getElementById('cfg-zelle-email') ? document.getElementById('cfg-zelle-email').value.trim() : 'tiendasyolove@gmail.com',
          cashNotes: document.getElementById('cfg-cash-notes') ? document.getElementById('cfg-cash-notes').value.trim() : 'Solo billetes en buen estado.'
        };
        localStorage.setItem('ty_payment_settings', JSON.stringify(paymentSettings));
        state.config.paymentInfo = `${paymentSettings.pmBank} | ${paymentSettings.pmId} | ${paymentSettings.pmPhone} | Binance ID: ${paymentSettings.binanceId}`;
        saveState();
        showToast('✅ Cuentas de pago guardadas y sincronizadas.');
      });
    }

    const btnSaveBanners = document.getElementById('btn-save-banners-config');
    if (btnSaveBanners) {
      btnSaveBanners.addEventListener('click', () => {
        const bannerSettings = {
          heroTitle: document.getElementById('cfg-banner-title') ? document.getElementById('cfg-banner-title').value.trim() : '',
          heroDesc: document.getElementById('cfg-banner-desc') ? document.getElementById('cfg-banner-desc').value.trim() : '',
          heroQuote: document.getElementById('cfg-banner-quote') ? document.getElementById('cfg-banner-quote').value.trim() : '',
          topAnnouncement: document.getElementById('cfg-top-announcement') ? document.getElementById('cfg-top-announcement').value.trim() : ''
        };
        localStorage.setItem('ty_banner_settings', JSON.stringify(bannerSettings));
        showToast('✅ Banners y textos de la tienda guardados.');
      });
    }

    // =========================================================================
    // FORZAR ACTUALIZACIÓN EN DISPOSITIVOS (BORRADO DE CACHÉ PWA)
    // =========================================================================
    function triggerDeviceForceRefresh() {
      const newVersion = 'v3.2_' + Date.now();
      localStorage.setItem('ty_system_version', newVersion);

      if ('caches' in window) {
        caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k))));
      }

      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ action: 'skipWaiting' });
        navigator.serviceWorker.controller.postMessage({ action: 'clearCache' });
      }

      const lblVer = document.getElementById('lbl-system-version-active');
      if (lblVer) lblVer.textContent = `Versión: ${newVersion.slice(0, 10)} Oficial`;

      showToast('🔄 ¡Caché invalidada! Todos los teléfonos y computadoras descargarán la versión nueva inmediatamente.', 'success');
    }

    const btnTopbarRefresh = document.getElementById('btn-topbar-force-refresh');
    if (btnTopbarRefresh) btnTopbarRefresh.addEventListener('click', triggerDeviceForceRefresh);

    const btnGlobalRefresh = document.getElementById('btn-force-cache-clear-global');
    if (btnGlobalRefresh) btnGlobalRefresh.addEventListener('click', triggerDeviceForceRefresh);

    // Vista previa de imagen al editar insumo
    const prodImgInput = document.getElementById('prod-image-url');
    if (prodImgInput) {
      prodImgInput.addEventListener('input', (e) => {
        const prev = document.getElementById('prod-image-preview');
        if (prev) prev.src = e.target.value.trim() || 'logo-yolo.png';
      });
    }

    const btnDashSeeAll = document.getElementById('btn-dash-see-all-orders');
    if (btnDashSeeAll) {
      btnDashSeeAll.addEventListener('click', () => {
        const ordersTabBtn = document.querySelector('[data-tab="admin-orders"]');
        if (ordersTabBtn) ordersTabBtn.click();
      });
    }

    const bcvPill = document.getElementById('topbar-bcv-pill');
    if (bcvPill) {
      bcvPill.style.cursor = 'pointer';
      bcvPill.addEventListener('click', () => fetchLiveBcvRateAdmin(true));
    }
  }

  // =========================================================================
  // GESTIÓN DE PERFILES DE ADMINISTRACIÓN MULTI-USUARIO
  // =========================================================================
  function initAdminProfileSwitcher() {
    const badgeEl = document.getElementById('admin-profile-badge');
    const nameEl = document.getElementById('admin-profile-name');
    const activeUserId = sessionStorage.getItem('TY_ADMIN_ACTIVE_USER') || 'moises';
    const activeUser = ADMIN_USERS[activeUserId] || ADMIN_USERS.moises;

    if (nameEl) nameEl.textContent = activeUser.name;
    if (badgeEl) {
      badgeEl.title = `Sesión activa: ${activeUser.name} (Toca para cambiar de usuario o bloquear)`;
      badgeEl.style.cursor = 'pointer';
      badgeEl.onclick = () => {
        handleLockSession();
      };
    }
  }

  // =========================================================================
  // CONSULTA EN TIEMPO REAL TASA OFICIAL BCV
  // =========================================================================
  async function fetchLiveBcvRateAdmin(showFeedback = false) {
    if (state.config.isManualRate && !showFeedback) {
      const topRateEl = document.getElementById('topbar-bcv-rate');
      if (topRateEl) topRateEl.textContent = `Bs. ${Number(state.config.rateBCV || 887.30).toFixed(2)}`;
      return;
    }
    try {
      const topRateEl = document.getElementById('topbar-bcv-rate');
      const pillEl = document.getElementById('topbar-bcv-pill');
      if (showFeedback && pillEl) {
        pillEl.style.opacity = '0.6';
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);
      const res = await fetch("https://ve.dolarapi.com/v1/dolares/oficial", { signal: controller.signal });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        const liveRate = Number(data.promedio);
        if (liveRate > 0) {
          state.config.rateBCV = liveRate;
          state.config.rateLastUpdated = new Date().toISOString();
          state.config.isManualRate = false;
          saveState();
          if (topRateEl) topRateEl.textContent = `Bs. ${liveRate.toFixed(2)}`;
          const cfgRateInput = document.getElementById('cfg-rate-bcv');
          if (cfgRateInput) cfgRateInput.value = liveRate.toFixed(2);
          if (pillEl) pillEl.style.opacity = '1';
          if (showFeedback) {
            showToast(`💵 Tasa BCV Oficial actualizada: Bs. ${liveRate.toFixed(2)} / $`, 'success');
          }
          if (state.adminTab === 'admin-finances') renderFinancesTable();
          if (state.adminTab === 'admin-orders') renderAdminOrders();
          if (state.adminTab === 'admin-quotes') renderAdminQuotes();
          return;
        }
      }
    } catch (err) {
      console.warn("Tasa BCV obtenida de caché local:", err.message);
    }

    const fallbackRate = Number(state.config.rateBCV || 887.30);
    const topRateEl = document.getElementById('topbar-bcv-rate');
    if (topRateEl) topRateEl.textContent = `Bs. ${fallbackRate.toFixed(2)}`;
    const pillEl = document.getElementById('topbar-bcv-pill');
    if (pillEl) pillEl.style.opacity = '1';
    if (showFeedback) {
      showToast(`💵 Tasa BCV: Bs. ${fallbackRate.toFixed(2)} / $`, 'info');
    }
  }

  // Arranque e inicialización
  document.addEventListener('DOMContentLoaded', () => {
    loadState();
    checkAuthentication();
    setupEventListeners();
    initAdminProfileSwitcher();
    fetchLiveBcvRateAdmin(false);
    renderAllAdminModules();
    syncCatalogFromCloudAdmin(true);

    // Actualización de tasa BCV periódica cada 30 min
    setInterval(() => fetchLiveBcvRateAdmin(false), 30 * 60 * 1000);
  });

})();
