/**
 * ============================================================================
 * TIENDAS YOLO® — CATÁLOGO PÚBLICO & TIENDA ONLINE (app.js v38.3)
 * Insumos para uñas, belleza y cuidado personal | Maracaibo, Venezuela
 * Funcionalidades: PWA, Bottom Nav, Modo Editor en Vivo, Pagos Autenticados,
 * Comprobantes en la Nube, Notas de Entrega Digitales, Club Yolo® y Cotizaciones.
 * ============================================================================
 */

(function () {
  'use strict';

  const STORAGE_KEY = 'TIENDAS_YOLO_DATA_V2';
  const PROFILE_STORAGE_KEY = 'TY_CLIENT_PROFILE_V1';
  const CLIENT_SESSION_KEY = 'TY_CLIENT_SESSION_V1';
  const EDITS_STORAGE_KEY = 'TY_LANDING_EDITS_V1';
  const ADMIN_AUTH_TOKEN_KEY = 'TY_ADMIN_AUTH_TOKEN';
  const ADMIN_CLOUD_ACTIONS = new Set([
    'save_landing_edits', 'save_product', 'delete_product',
    'upload_photo', 'delete_photo', 'update_config', 'auth_verify', 'save_client'
  ]);

  // SHA-256 ligero únicamente para retrocompatibilidad de cuentas de clientes (Club Yolo®)
  // Cero PINs administrativos ni validación de admin en el navegador (v38.0 Security Hardened)
  function sha256Hex(str) {
    const utf8 = unescape(encodeURIComponent(String(str)));
    const rightRotate = (v, amt) => (v >>> amt) | (v << (32 - amt));
    const maxWord = Math.pow(2, 32);
    const words = [];
    const bitLen = utf8.length * 8;
    const hash = sha256Hex._h || (sha256Hex._h = []);
    const k = sha256Hex._k || (sha256Hex._k = []);
    if (hash.length === 0) {
      let primeCounter = 0;
      const isComp = {};
      for (let cand = 2; primeCounter < 64; cand++) {
        if (!isComp[cand]) {
          for (let i = 0; i < 313; i += cand) isComp[i] = cand;
          if (primeCounter < 8) hash[primeCounter] = (Math.pow(cand, 0.5) * maxWord) | 0;
          k[primeCounter++] = (Math.pow(cand, 1 / 3) * maxWord) | 0;
        }
      }
    }
    const h = hash.slice(0);
    const padded = utf8 + '\x80';
    let padStr = padded;
    while ((padStr.length % 64) !== 56) padStr += '\x00';
    for (let i = 0; i < padStr.length; i++) {
      words[i >> 2] |= padStr.charCodeAt(i) << ((3 - (i % 4)) * 8);
    }
    words[words.length] = (bitLen / maxWord) | 0;
    words[words.length] = bitLen | 0;
    for (let j = 0; j < words.length;) {
      const w = words.slice(j, j += 16);
      const oldH = h.slice(0);
      for (let i = 0; i < 64; i++) {
        const w15 = w[i - 15], w2 = w[i - 2];
        const a = h[0], e = h[4];
        const t1 = h[7]
          + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
          + ((e & h[5]) ^ ((~e) & h[6]))
          + k[i]
          + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0);
        const t2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
          + ((a & h[1]) ^ (a & h[2]) ^ (h[1] & h[2]));
        h.unshift((t1 + t2) | 0);
        h[4] = (h[4] + t1) | 0;
        h.pop();
      }
      for (let i = 0; i < 8; i++) h[i] = (h[i] + oldH[i]) | 0;
    }
    let out = '';
    for (let i = 0; i < 8; i++) {
      for (let j = 3; j >= 0; j--) {
        const b = (h[i] >> (j * 8)) & 255;
        out += (b < 16 ? '0' : '') + b.toString(16);
      }
    }
    return out;
  }

  function getEditorAuthToken() {
    try {
      return String(sessionStorage.getItem(ADMIN_AUTH_TOKEN_KEY) || '').trim();
    } catch (e) {
      return '';
    }
  }

  function clearEditorAuthSession() {
    try {
      sessionStorage.removeItem('TY_ADMIN_AUTH');
      sessionStorage.removeItem(ADMIN_AUTH_TOKEN_KEY);
      localStorage.removeItem('TY_ADMIN_EDIT_HANDOFF');
    } catch (e) {}
  }

  function sanitizeLandingPlainText(rawVal) {
    let s = String(rawVal === undefined || rawVal === null ? '' : rawVal);
    s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
    s = s.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
    s = s.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '');
    s = s.replace(/<br\s*\/?>/gi, ' ');
    s = s.replace(/<[^>]*>/g, '');
    s = s.replace(/javascript\s*:/gi, '');
    s = s.replace(/vbscript\s*:/gi, '');
    s = s.replace(/data\s*:\s*text\/html/gi, '');
    s = s.replace(/\bon[a-z]+\s*=/gi, '');
    s = s.replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    return s.length > 2000 ? s.slice(0, 2000) : s;
  }

  function sanitizeCssColor(hex) {
    const clean = String(hex || '').trim();
    return /^#[0-9a-fA-F]{3,8}$/.test(clean) ? clean : '#d585ac';
  }

  function sanitizeUrlAttr(url) {
    const clean = String(url || '').trim();
    if (!clean || /^(javascript|vbscript|data:text\/html)/i.test(clean)) {
      return 'logo-yolo.png';
    }
    return escapeHtmlInline(clean);
  }

  function stripSheetApostrophe(val) {
    return String(val === undefined || val === null ? '' : val)
      .trim()
      .replace(/^'+(?=[=+\-@\t\r\n])/, '');
  }

  function cleanPhoneDisplay(val) {
    return stripSheetApostrophe(val);
  }

  function formatClientLevelLabel(raw) {
    const s = stripSheetApostrophe(raw);
    if (!s) return '🌟 Cliente Yolo';
    return s.replace(/\bmanicuristas?\b/gi, 'Cliente');
  }

  function sanitizeClientProfileFields(profile) {
    if (!profile || typeof profile !== 'object') return profile;
    return Object.assign({}, profile, {
      name: stripSheetApostrophe(profile.name || ''),
      phone: cleanPhoneDisplay(profile.phone || ''),
      doc: stripSheetApostrophe(profile.doc || ''),
      salon: stripSheetApostrophe(profile.salon || ''),
      instagram: stripSheetApostrophe(profile.instagram || ''),
      address: stripSheetApostrophe(profile.address || ''),
      gpsCoords: stripSheetApostrophe(profile.gpsCoords || ''),
      level: formatClientLevelLabel(profile.level || '🌟 Cliente Yolo')
    });
  }

  function syncGalleriesFallbackToCloud() {
    try {
      const map = {};
      (state.products || []).forEach(p => {
        if (p && p.id && Array.isArray(p.galeria) && p.galeria.length > 0) {
          map[p.id] = p.galeria.filter(Boolean);
        }
      });
      callCloudApi('update_config', { key: 'PRODUCT_GALLERIES_JSON', value: JSON.stringify(map) }, 'POST');
    } catch (e) {}
  }

  // Resuelve rutas de imagen para soportar raíz, subcarpeta assets/ y URLs de Google Drive
  function resolveImgPath(filename) {
    if (!filename) return 'logo-yolo.png?v=18';
    if (filename.startsWith('http') || filename.startsWith('data:')) return filename;
    const clean = filename.replace(/^assets\//, '');
    return (clean === 'logo-yolo.png' || clean === 'logo-yolo.jpeg') ? 'logo-yolo.png?v=18' : clean;
  }

  // Cliente Cloud API (Google Sheets + Google Drive via Apps Script)
  function getCloudApiUrl() {
    const u = (state && state.config && state.config.sheetsApiUrl) || DEFAULT_SHEETS_URL;
    return (u && u.includes('script.google.com')) ? u : DEFAULT_SHEETS_URL;
  }

  async function callCloudApi(action, data = {}, method = 'POST') {
    const apiUrl = getCloudApiUrl();
    if (!apiUrl) return { success: false, offline: true, error: 'Sin URL de nube' };
    try {
      let res;
      if (method === 'GET') {
        const sep = apiUrl.includes('?') ? '&' : '?';
        let extra = '';
        if (data && typeof data === 'object') {
          Object.keys(data).forEach(k => {
            if (data[k] !== undefined && data[k] !== null && data[k] !== '') {
              extra += `&${encodeURIComponent(k)}=${encodeURIComponent(String(data[k]))}`;
            }
          });
        }
        res = await fetch(`${apiUrl}${sep}action=${encodeURIComponent(action)}${extra}&_ts=${Date.now()}`);
      } else {
        const isPublicVoucherUpload = action === 'upload_photo' && data && String(data.subfolder || '').toLowerCase() === 'comprobantes';
        const isAdminAction = ADMIN_CLOUD_ACTIONS.has(action) && !isPublicVoucherUpload;
        const bodyObj = { action, data };
        if (isAdminAction) {
          const adminTok = getEditorAuthToken();
          if (adminTok) bodyObj.authToken = adminTok;
        }
        if (state && state.clientProfile && state.clientProfile.clientToken) {
          bodyObj.clientToken = state.clientProfile.clientToken;
        }
        res = await fetch(apiUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(bodyObj)
        });
      }
      const json = await res.json();
      const isPublicVoucherCheck = action === 'upload_photo' && data && String(data.subfolder || '').toLowerCase() === 'comprobantes';
      if (json && !json.success && (json.code === 'AUTH_REQUIRED' || json.status === 401) && ADMIN_CLOUD_ACTIONS.has(action) && !isPublicVoucherCheck) {
        clearEditorAuthSession();
        if (state && state.isEditMode) toggleLiveEditMode();
        const bar = document.getElementById('editor-control-bar');
        if (bar) bar.style.display = 'none';
        document.body.classList.remove('admin-authorized');
        showToast('🔒 Tu sesión de editor expiró. Ingresa nuevamente desde el Panel Administrador.', 'error');
      }
      return json || { success: false, error: 'Respuesta vacía' };
    } catch (err) {
      console.warn(`[Cloud ${action}] error:`, err);
      return { success: false, offline: true, error: String(err && err.message || err) };
    }
  }

  async function uploadPhotoToCloud(dataUrl, fileName = 'producto.jpg', subfolder = 'productos', oldUrl = '', productId = '') {
    showToast('☁️ Subiendo foto a Google Drive...', 'info');
    const res = await callCloudApi('upload_photo', {
      base64: dataUrl,
      fileName: fileName,
      subfolder: subfolder,
      oldUrl: oldUrl || '',
      productId: productId || ''
    }, 'POST');
    if (res && res.success && res.data && res.data.url) {
      return { ok: true, url: res.data.url, fileId: res.data.fileId || '' };
    }
    return { ok: false, url: dataUrl, error: (res && res.error) || 'No se pudo subir a Drive' };
  }

  async function syncCatalogFromCloud() {
    const res = await callCloudApi('get_catalog', {}, 'GET');
    if (!res || !res.success || !res.data || Number(res.data.storageVersion || 0) < 2) {
      return false;
    }
    const cloudData = res.data;
    if (Array.isArray(cloudData.inventario) && cloudData.inventario.length > 0) {
      state.products = cloudData.inventario;
      saveData();
      renderCategories();
      renderProducts();
    }
    if (cloudData.landingEdits && typeof cloudData.landingEdits === 'object' && Object.keys(cloudData.landingEdits).length > 0) {
      try {
        const safeEdits = {};
        for (const id in cloudData.landingEdits) {
          if (!Object.prototype.hasOwnProperty.call(cloudData.landingEdits, id)) continue;
          const cleanTxt = sanitizeLandingPlainText(cloudData.landingEdits[id]);
          safeEdits[id] = cleanTxt;
          const el = document.getElementById(id);
          if (el) el.textContent = cleanTxt;
        }
        localStorage.setItem(EDITS_STORAGE_KEY, JSON.stringify(safeEdits));
      } catch (e) {}
    }
    if (cloudData.config && typeof cloudData.config === 'object') {
      const cc = cloudData.config;
      // Descuento por pago en divisas desactivado permanentemente a solicitud de la tienda
      state.config.cashDiscountPercent = 0;
      if (cc.pricingMode) state.config.pricingMode = String(cc.pricingMode);
      if (cc.tasaFijaTienda !== undefined && cc.tasaFijaTienda !== '') {
        const parsedFixed = Number(cc.tasaFijaTienda) || 0;
        if (parsedFixed > 0) state.config.tasaFijaTienda = parsedFixed;
      }
      if (cc.priceRoundingMode) state.config.priceRoundingMode = String(cc.priceRoundingMode);
      if (cc.bcvSyncMode) state.config.bcvSyncMode = String(cc.bcvSyncMode);
      if (cc.ABOUT_SPACE_PHOTO_URL !== undefined) {
        state.config.aboutSpacePhotoUrl = String(cc.ABOUT_SPACE_PHOTO_URL || '').trim();
      }
      if (cc.ABOUT_SPACE_PHOTO_CAPTION !== undefined) {
        state.config.aboutSpacePhotoCaption = String(cc.ABOUT_SPACE_PHOTO_CAPTION || '').trim();
      }
      if (cc.TOP_ANNOUNCEMENT !== undefined && String(cc.TOP_ANNOUNCEMENT || '').trim()) {
        const cleanAnn = sanitizeLandingPlainText(cc.TOP_ANNOUNCEMENT).slice(0, 140);
        state.config.topAnnouncement = cleanAnn;
        try {
          const prevB = JSON.parse(localStorage.getItem('ty_banner_settings') || '{}');
          prevB.topAnnouncement = cleanAnn;
          localStorage.setItem('ty_banner_settings', JSON.stringify(prevB));
        } catch (e) {}
        applyTopAnnouncementToDOM(cleanAnn);
      }
      if (cc.PAYMENT_SETTINGS_JSON) {
        try {
          const parsedPm = typeof cc.PAYMENT_SETTINGS_JSON === 'object'
            ? cc.PAYMENT_SETTINGS_JSON
            : JSON.parse(String(cc.PAYMENT_SETTINGS_JSON));
          if (parsedPm && typeof parsedPm === 'object' && !Array.isArray(parsedPm)) {
            const safePm = {};
            ['pmBank', 'pmId', 'pmPhone', 'binanceId', 'binanceEmail', 'zelleEmail', 'cashNotes'].forEach(k => {
              if (parsedPm[k] !== undefined && parsedPm[k] !== null) {
                safePm[k] = sanitizeLandingPlainText(parsedPm[k]).slice(0, 120);
              }
            });
            if (Object.keys(safePm).length > 0) {
              state.config.paymentSettings = safePm;
              localStorage.setItem('ty_payment_settings', JSON.stringify(safePm));
              applyPaymentSettingsToDOM(safePm);
            }
          }
        } catch (e) {}
      }
      if (Number(cc.rateBinance) > 0 && !state.config.rateBinance) state.config.rateBinance = Number(cc.rateBinance);
      if (Number(cc.rateBCVEuro) > 0 && !state.config.rateBCVEuro) state.config.rateBCVEuro = Number(cc.rateBCVEuro);
      if (cc.whatsappNumber) state.config.whatsappNumber = String(cc.whatsappNumber);
      delete state.config.adminPin;
      delete state.config.userPinHashes;
      // Sincronizar rubros / categorías personalizados desde la nube
      if (cc.CUSTOM_CATEGORIES_JSON) {
        try {
          const parsedCats = JSON.parse(String(cc.CUSTOM_CATEGORIES_JSON));
          if (Array.isArray(parsedCats)) {
            state.config.customCategories = parsedCats.map(c => String(c || '').trim()).filter(Boolean);
            populateEditorCategorySelect();
          }
        } catch (e) {}
      }
      // Hidratar galerías multi-foto desde respaldo Config si Code.gs aún está en v2.0
      if (cc.PRODUCT_GALLERIES_JSON) {
        try {
          const galMap = JSON.parse(String(cc.PRODUCT_GALLERIES_JSON));
          if (galMap && typeof galMap === 'object') {
            state.products.forEach(p => {
              if ((!Array.isArray(p.galeria) || p.galeria.length === 0) && Array.isArray(galMap[p.id]) && galMap[p.id].length > 0) {
                p.galeria = galMap[p.id].filter(Boolean);
              }
            });
          }
        } catch (e) {}
      }
      saveData();
      renderAboutSpacePhoto();
      refreshCartPricesFromCatalog();
      renderColorFilterBar();
      renderProducts();
      updateCartUI();
    } else if (Array.isArray(cloudData.inventario) && cloudData.inventario.length > 0) {
      renderColorFilterBar();
    }
    return true;
  }

  // CATÁLOGO SEMILLA INICIAL
  const SEED_PRODUCTS = [
    {
      id: "TY-PROD-001",
      sku: "YOLO-001",
      nombre: "Cat Eye MY (Colección Ojo de Gato)",
      categoria: "Esmaltes Semipermanentes",
      descripcion: "Esmalte semipermanente efecto ojo de gato magnético multidimensional. Alta densidad y brillo cristalino.",
      precioUSD: 16.00,
      costoUSD: 9.50,
      stockActual: 30,
      stockMinimo: 5,
      unidad: "Colección",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png",
      colores: [
        { nombre: "01 Galaxia Rose", hex: "#e05297" },
        { nombre: "02 Silver Star", hex: "#d1d5db" },
        { nombre: "03 Deep Purple", hex: "#6b21a8" },
        { nombre: "04 Golden Sun", hex: "#eab308" },
        { nombre: "05 Emerald Green", hex: "#059669" }
      ]
    },
    {
      id: "TY-PROD-002",
      sku: "YOLO-002",
      nombre: "Jelly Gel MY (Esmaltes Translúcidos)",
      categoria: "Esmaltes Semipermanentes",
      descripcion: "Colección de esmaltes translúcidos efecto gelatina / vidrio coreano. Cobertura uniforme y brillo espejo.",
      precioUSD: 10.00,
      costoUSD: 5.50,
      stockActual: 25,
      stockMinimo: 5,
      unidad: "Colección",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png",
      colores: [
        { nombre: "Jelly Cherry", hex: "#dc2626" },
        { nombre: "Peach Pink", hex: "#fb7185" },
        { nombre: "Berry Purple", hex: "#a855f7" },
        { nombre: "Nude Caramel", hex: "#d97706" }
      ]
    },
    {
      id: "TY-PROD-003",
      sku: "YOLO-003",
      nombre: "Colección Amatista x6 Geles",
      categoria: "Esmaltes Semipermanentes",
      descripcion: "Set de 6 tonos violetas y púrpuras semipermanentes ultra pigmentados para manicure de salón.",
      precioUSD: 12.00,
      costoUSD: 6.80,
      stockActual: 20,
      stockMinimo: 4,
      unidad: "Set x6",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-004",
      sku: "YOLO-004",
      nombre: "Finish Gel MY 15ml (Top Coat Extremo)",
      categoria: "Esmaltes Semipermanentes",
      descripcion: "Sellador final no wipe de alto impacto. No amarillea y mantiene el brillo impecable por más de 25 días.",
      precioUSD: 3.00,
      costoUSD: 1.50,
      stockActual: 60,
      stockMinimo: 15,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-005",
      sku: "YOLO-005",
      nombre: "Top Coat Matte MY 15ml",
      categoria: "Esmaltes Semipermanentes",
      descripcion: "Sellador mate efecto terciopelo sedoso para acabados modernos y elegantes.",
      precioUSD: 3.00,
      costoUSD: 1.50,
      stockActual: 40,
      stockMinimo: 10,
      unidad: "Unidad",
      destacado: "NO",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-006",
      sku: "YOLO-006",
      nombre: "Protein Bond KR (Deshidratador y Primer)",
      categoria: "Preparadores",
      descripcion: "Fórmula niveladora libre de ácido con keratina. Máxima adherencia sin dañar la uña natural.",
      precioUSD: 2.00,
      costoUSD: 1.00,
      stockActual: 50,
      stockMinimo: 12,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-007",
      sku: "YOLO-007",
      nombre: "Uñas Postizas Decoradas con Piedras",
      categoria: "Uñas Postizas Decoradas",
      descripcion: "Set de uñas press-on listas para aplicar con cristalería incrustada y acabados de lujo.",
      precioUSD: 1.50,
      costoUSD: 0.70,
      stockActual: 35,
      stockMinimo: 8,
      unidad: "Set",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-008",
      sku: "YOLO-008",
      nombre: "Set de Pinceles para Gel UV & Polygel",
      categoria: "Pinceles",
      descripcion: "Pinceles de corte plano y lengua de gato para aplicación precisa de sistemas artificiales.",
      precioUSD: 2.00,
      costoUSD: 0.90,
      stockActual: 45,
      stockMinimo: 10,
      unidad: "Set",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-009",
      sku: "YOLO-009",
      nombre: "Punteros Dotting Tools Nail Art (x5)",
      categoria: "Herramientas",
      descripcion: "5 herramientas de doble punta con esferas metálicas para mandalas, puntos y flores.",
      precioUSD: 2.00,
      costoUSD: 0.85,
      stockActual: 30,
      stockMinimo: 6,
      unidad: "Set x5",
      destacado: "NO",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-010",
      sku: "YOLO-010",
      nombre: "Pinceles Liner Ultrafinos Nail Art (x3)",
      categoria: "Pinceles",
      descripcion: "Set de 3 liners de precisión (7mm, 9mm, 11mm) para líneas francesas y trazos finos.",
      precioUSD: 2.00,
      costoUSD: 0.90,
      stockActual: 40,
      stockMinimo: 8,
      unidad: "Set x3",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-011",
      sku: "YOLO-011",
      nombre: "Pestañas Corridas Efecto 3D/5D",
      categoria: "Otros",
      descripcion: "Pestañas postizas en tira con banda flexible y efecto volumen ruso natural.",
      precioUSD: 2.00,
      costoUSD: 0.80,
      stockActual: 50,
      stockMinimo: 10,
      unidad: "Par",
      destacado: "NO",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-012",
      sku: "YOLO-012",
      nombre: "Aceite de Cutícula Nutritivo MY",
      categoria: "Preparadores",
      descripcion: "Aceite aromático con gotero y vitaminas para sellar y nutrir la piel post manicura.",
      precioUSD: 1.50,
      costoUSD: 0.70,
      stockActual: 45,
      stockMinimo: 10,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-013",
      sku: "YOLO-013",
      nombre: "Lima Sponge Pulidora 100/180",
      categoria: "Limas",
      descripcion: "Bloque amortiguado de grano fino para abrir canales de adherencia y suavizar bordes.",
      precioUSD: 1.00,
      costoUSD: 0.45,
      stockActual: 100,
      stockMinimo: 20,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-014",
      sku: "YOLO-014",
      nombre: "Lima Profesional Zebra 80/80",
      categoria: "Limas",
      descripcion: "Lima de grano extra fuerte para rebajar acrílico, polygel y dar forma a puntas estructurales.",
      precioUSD: 0.50,
      costoUSD: 0.22,
      stockActual: 120,
      stockMinimo: 25,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-015",
      sku: "YOLO-015",
      nombre: "Tips Softgel x240 Preformados",
      categoria: "Tips Uñas Jelly/softgel",
      descripcion: "Caja de 240 cápsulas de gel flexibles (coffin, almendra o stiletto) de cobertura completa.",
      precioUSD: 7.00,
      costoUSD: 3.90,
      stockActual: 30,
      stockMinimo: 6,
      unidad: "Caja x240",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-016",
      sku: "YOLO-016",
      nombre: "UV Builder Gel MY 30g Constructor",
      categoria: "Geles",
      descripcion: "Gel constructor autonivelante de alta viscosidad para esculpido con moldes y tips.",
      precioUSD: 2.50,
      costoUSD: 1.20,
      stockActual: 35,
      stockMinimo: 8,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-017",
      sku: "YOLO-017",
      nombre: "Rubber Base Nude & Shimmer MY 15ml",
      categoria: "Esmaltes Semipermanentes",
      descripcion: "Base niveladora con color para fortalecer uñas débiles y dar estructura tipo kapping.",
      precioUSD: 2.00,
      costoUSD: 0.95,
      stockActual: 50,
      stockMinimo: 12,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png",
      colores: [
        { nombre: "Cover Nude", hex: "#e2b39c" },
        { nombre: "Milky White", hex: "#f3f4f6" },
        { nombre: "Soft Pink", hex: "#fbcfe8" },
        { nombre: "Shimmer Rose", hex: "#f472b6" }
      ]
    },
    {
      id: "TY-PROD-018",
      sku: "YOLO-018",
      nombre: "Spider Gel Elástico para Nail Art",
      categoria: "Decoraciones",
      descripcion: "Gel elástico de máxima densidad para trazos geométricos perfectos y telaraña.",
      precioUSD: 2.00,
      costoUSD: 0.90,
      stockActual: 30,
      stockMinimo: 6,
      unidad: "Unidad",
      destacado: "NO",
      activo: "SI",
      imagenURL: "spider-gel-negro.jpg",
      colores: [
        { nombre: "Negro Intenso", hex: "#111827", imagenURL: "spider-gel-negro.jpg" },
        { nombre: "Blanco Puro", hex: "#ffffff", imagenURL: "spider-gel-blanco.jpg" },
        { nombre: "Oro Metálico", hex: "#ca8a04", imagenURL: "spider-gel-oro.jpg" },
        { nombre: "Plata Brillo", hex: "#9ca3af", imagenURL: "spider-gel-plata.jpg" }
      ]
    },
    {
      id: "TY-PROD-019",
      sku: "YOLO-019",
      nombre: "Polvo Aurora Efecto Espejo Unicornio",
      categoria: "Decoraciones",
      descripcion: "Pigmento micronizado con aplicador de esponja para efecto tornasol / espejo sobre gel.",
      precioUSD: 2.50,
      costoUSD: 1.10,
      stockActual: 25,
      stockMinimo: 5,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-020",
      sku: "YOLO-020",
      nombre: "Drill Torno Profesional 45.000 RPM",
      categoria: "Herramientas",
      descripcion: "Pulidor eléctrico profesional recargable para retiro express y manicura rusa. Ultra silencioso.",
      precioUSD: 43.00,
      costoUSD: 26.00,
      stockActual: 10,
      stockMinimo: 2,
      unidad: "Equipo",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-021",
      sku: "YOLO-021",
      nombre: "Mini Lámpara Jelly Flash Curing LED",
      categoria: "Herramientas",
      descripcion: "Lámpara de mano tipo linterna para precurado y fijación instantánea de tips softgel.",
      precioUSD: 8.00,
      costoUSD: 4.50,
      stockActual: 18,
      stockMinimo: 4,
      unidad: "Unidad",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    },
    {
      id: "TY-PROD-022",
      sku: "YOLO-022",
      nombre: "Lámpara UV/LED Sun 168W Secado Rápido",
      categoria: "Herramientas",
      descripcion: "Cabina profesional de 168W con temporizador inteligente y base desmontable para pedicura.",
      precioUSD: 18.00,
      costoUSD: 10.50,
      stockActual: 12,
      stockMinimo: 3,
      unidad: "Equipo",
      destacado: "SI",
      activo: "SI",
      imagenURL: "logo-yolo.png"
    }
  ];

  const DEFAULT_SHEETS_URL = "https://script.google.com/macros/s/AKfycby7q4Lyy_RF3qFjW2jdzKVqKQHODW2tMTBEBbG4EcFXosdrzE_iOCxeodVWYis0_-1QCQ/exec";

  const DEFAULT_STORE_RATE = 1100;

  const DEFAULT_CONFIG = {
    sheetsApiUrl: DEFAULT_SHEETS_URL,
    rateBCV: 947.40,
    rateBCVEuro: 1011.45,
    rateBinance: 1088.69,
    tasaFijaTienda: DEFAULT_STORE_RATE,
    pricingMode: "manual",
    priceRoundingMode: "exact",
    bcvSyncMode: "bcv_direct",
    aboutSpacePhotoUrl: "",
    aboutSpacePhotoCaption: "",
    rateLastUpdated: new Date().toISOString(),
    whatsappNumber: "584146553430",
    deliveryFreeMinUSD: null,
    deliveryFlatFeeUSD: 2.50,
    paymentInfo: "Banesco (0134) | CI: V-28123456 | Telf: 0414-6553430\nBinance Pay ID: 829140291 (USDT)",
    vipClubActive: true,
    vipMinOrders: 5,
    vipDiscountPercent: 10,
    cashDiscountPercent: 0,
    heroBgImage: "hero-banner-shelf.jpg",
    heroBgOpacity: 34
  };

  // ============================================================================
  // MOTOR DE PRECIOS v36 — BOLÍVARES CON TASA DE LA TIENDA + REF. USD EXACTO
  // Línea 1: Bs. = Precio Base USD × Tasa de la Tienda (tasaFijaTienda, def. 1100)
  // Línea 2: Ref. $X.XX exacto (sin inflar ni mostrar BCV al público)
  // ============================================================================
  function formatBsVE(val) {
    return `Bs. ${Number(val || 0).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function formatRefUsd(val) {
    return `Ref. $${Number(val || 0).toFixed(2)}`;
  }

  function getStoreRate() {
    const cfg = state.config || {};
    const fixedRate = Number(cfg.tasaFijaTienda || 0);
    return fixedRate > 0 ? fixedRate : DEFAULT_STORE_RATE;
  }

  function getStorePricingContext() {
    const cfg = state.config || {};
    const storeRate = getStoreRate();
    return {
      storeRate,
      fixedRate: storeRate,
      activeTargetRate: storeRate,
      mode: 'manual',
      rounding: 'exact',
      ratio: 1
    };
  }

  function getPublicPrice(baseUsd) {
    const base = Math.max(0, Number(baseUsd) || 0);
    return Math.round(base * 100) / 100;
  }

  // Alias retrocompatible: devuelve siempre el precio base USD exacto (sin conversión BCV)
  function getPublicBcvPrice(baseUsd) {
    return getPublicPrice(baseUsd);
  }

  function calcPriceBs(usdAmount) {
    const usd = Math.max(0, Number(usdAmount) || 0);
    return Math.round(usd * getStoreRate() * 100) / 100;
  }

  function refreshCartPricesFromCatalog() {
    if (!Array.isArray(state.cart) || state.cart.length === 0) return;
    let changed = false;
    state.cart.forEach(item => {
      const prod = (state.products || []).find(p => p.id === item.id);
      if (prod) {
        const nextPrice = getPublicPrice(prod.precioUSD);
        if (nextPrice !== Number(item.precioUSD)) {
          item.precioUSD = nextPrice;
          item.precioBaseUSD = nextPrice;
          changed = true;
        }
      }
    });
    if (changed) saveData();
  }

  function updateEditorBcvPreview() {
    const bar = document.getElementById('pe-bcv-live-preview');
    const inp = document.getElementById('pe-input-price');
    if (!bar || !inp) return;
    const base = getPublicPrice(parseFloat(String(inp.value || '0').replace(',', '.')) || 0);
    const storeRate = getStoreRate();
    const bsAmt = calcPriceBs(base);
    bar.innerHTML = `💡 En tienda pública se verá: <strong>${formatBsVE(bsAmt)}</strong> · Ref. $${base.toFixed(2)} <span style="opacity:0.82;">(Tasa Tienda: ${formatBsVE(storeRate)})</span>`;
  }

  // Coordenadas oficiales de Tiendas Yolo Maracaibo (Urb. El Trébol / Circunvalación 2 Sur)
  const STORE_LOCATION = {
    name: "Tiendas Yolo® Maracaibo (Urb. El Trébol / C-2 Sur)",
    lat: 10.60542008723256,
    lng: -71.6592591041028
  };

  // Rutagrama Urbano de Maracaibo: Factor de desvío vial sobre distancia ortodrómica (Haversine)
  // En la red vial urbana de Maracaibo (circunvalaciones C-1, C-2, avenidas principales),
  // la ruta vehicular es ~25% mayor a la línea recta.
  const URBAN_CIRCUITY_FACTOR = 1.25;

  // Fórmula de Haversine + Factor de Rutagrama Vial Urbano de Maracaibo
  function calculateDistanceKm(lat1, lon1, lat2, lon2) {
    const R = 6371; // Radio de la Tierra en km
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    const straightKm = R * c;
    const roadKm = straightKm * URBAN_CIRCUITY_FACTOR;
    return Math.round(roadKm * 10) / 10; // Redondeado a 1 decimal
  }

  // Validador y corrector de coordenadas geográficas de Maracaibo y Zulia
  function sanitizeMaracaiboCoords(lat, lng) {
    if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) return null;
    // Si el usuario copió las coordenadas al revés (ej: -71.65, 10.60)
    if (Math.abs(lat) > 50 && Math.abs(lng) < 25) {
      const temp = lat;
      lat = lng;
      lng = temp;
    }
    // Maracaibo está en latitud Norte (positiva ~10.x) y longitud Oeste (negativa ~ -71.x)
    lat = Math.abs(lat);
    if (lng > 0) lng = -lng;
    return { lat, lng };
  }

  // Catálogo de enlaces cortos frecuentes o pre-resueltos de clientes
  const KNOWN_MAPS_SHORTLINKS = {
    'UqVAbrW1Vt7RPokCA': { lat: 10.529848, lng: -71.683681, label: 'San Francisco / Maracaibo Sur' }
  };

  // Verifica si es un enlace corto de Google Maps (maps.app.goo.gl o goo.gl/maps)
  function isShortGoogleMapsUrl(str) {
    if (!str || typeof str !== 'string') return false;
    return /maps\.app\.goo\.gl\/|goo\.gl\/maps\//i.test(str.trim());
  }

  // Resolver en backend serverless o catálogo enlaces cortos de Maps
  async function resolveShortGoogleMapsUrl(shortUrl) {
    if (!shortUrl) return null;
    const cleanUrl = shortUrl.trim();

    // 1. Verificación instantánea en enlaces pre-resueltos
    const codeMatch = cleanUrl.match(/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/([a-zA-Z0-9_-]+)/i);
    if (codeMatch && codeMatch[1] && KNOWN_MAPS_SHORTLINKS[codeMatch[1]]) {
      const entry = KNOWN_MAPS_SHORTLINKS[codeMatch[1]];
      return sanitizeMaracaiboCoords(entry.lat, entry.lng);
    }

    // 2. Consulta al backend Google Apps Script en la nube
    try {
      const sheetsUrl = (state.config && state.config.sheetsApiUrl) || DEFAULT_SHEETS_URL;
      const target = `${sheetsUrl}?action=resolve_maps_url&url=${encodeURIComponent(cleanUrl)}`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6500);
      const res = await fetch(target, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (res.ok) {
        const json = await res.json();
        if (json && json.success && json.data) {
          if (json.data.matchedCoords) {
            const parsed = parseCoordinatesString(json.data.matchedCoords);
            if (parsed) return parsed;
          }
          if (json.data.finalUrl) {
            const parsed = parseCoordinatesString(json.data.finalUrl);
            if (parsed) return parsed;
          }
        }
      }
    } catch (err) {
      console.warn("No se pudo resolver el enlace de Maps en backend:", err.message);
    }
    return null;
  }

  // Extractor inteligente de coordenadas (lat/lng directas, enlaces Google Maps, daddr, search, !3d/!4d)
  function parseCoordinatesString(str) {
    if (!str || typeof str !== 'string') return null;
    const trimmed = str.trim();

    // 1. Embed o URL de Google Maps con !3d y !4d
    const embedMatch = trimmed.match(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/);
    if (embedMatch) {
      return sanitizeMaracaiboCoords(parseFloat(embedMatch[1]), parseFloat(embedMatch[2]));
    }

    // 2. URL de Google Maps con @lat,lng
    const atMatch = trimmed.match(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/);
    if (atMatch) {
      return sanitizeMaracaiboCoords(parseFloat(atMatch[1]), parseFloat(atMatch[2]));
    }

    // 3. Redirección de Google Maps search: /maps/search/10.529848,+-71.683681
    const searchMatch = trimmed.match(/\/maps\/search\/(-?\d{1,2}\.\d+)[,\s+]+(-?\d{1,3}\.\d+)/);
    if (searchMatch) {
      return sanitizeMaracaiboCoords(parseFloat(searchMatch[1]), parseFloat(searchMatch[2]));
    }

    // 4. Parámetros de query: ?q=, &q=, daddr=, destination=, ll=, query=
    const queryMatch = trimmed.match(/(?:[?&]|\b)(?:q|daddr|destination|ll|query)=(-?\d{1,2}\.\d+)[,\s+]+(-?\d{1,3}\.\d+)/);
    if (queryMatch) {
      return sanitizeMaracaiboCoords(parseFloat(queryMatch[1]), parseFloat(queryMatch[2]));
    }

    // 5. Coordenadas directas: "10.6427, -71.6125" o "10.6427 -71.6125"
    const directMatch = trimmed.match(/(-?\d{1,2}\.\d+)[,\s+]+(-?\d{1,3}\.\d+)/);
    if (directMatch) {
      return sanitizeMaracaiboCoords(parseFloat(directMatch[1]), parseFloat(directMatch[2]));
    }

    return null;
  }

  // Tarificador de Delivery por kilometraje oficial: $0.50/km (Desde coordenadas de origen)
  function getDeliveryFeeByKm(km) {
    if (km === null || km === undefined || isNaN(km)) {
      return 1.50; // Tarifa referencial estimada
    }
    const calculated = Math.round(km * 0.50 * 100) / 100;
    return Math.max(1.00, calculated);
  }

  const state = {
    products: [],
    cart: [],
    orders: [],
    quotes: [],
    config: Object.assign({}, DEFAULT_CONFIG),
    clientProfile: null,
    tempPaymentVoucher: null,
    activeCategory: 'all',
    activeColorFilter: 'all',
    searchQuery: '',
    sortCriteria: 'featured',
    cardQuantities: {},
    selectedColors: {},
    isEditMode: false,
    deferredPwaPrompt: null,
    currentPaymentOrder: null,
    deliveryDistanceKm: null,
    deliveryCoords: null
  };

  // ============================================================================
  // CARGA Y PERSISTENCIA DE DATOS
  // ============================================================================
  function loadData() {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        state.products = (parsed.products && parsed.products.length > 0) ? parsed.products : SEED_PRODUCTS;
        state.orders = parsed.orders || [];
        state.quotes = parsed.quotes || [];
        state.config = Object.assign({}, DEFAULT_CONFIG, parsed.config || {});
        // Garantizar que la URL de sheets esté siempre presente
        if (!state.config.sheetsApiUrl || !state.config.sheetsApiUrl.includes('script.google.com')) {
          state.config.sheetsApiUrl = DEFAULT_SHEETS_URL;
        }
        if (!(Number(state.config.tasaFijaTienda) > 0)) {
          state.config.tasaFijaTienda = DEFAULT_STORE_RATE;
        }
        state.cart = parsed.cart || [];
      } else {
        state.products = SEED_PRODUCTS;
        state.config = Object.assign({}, DEFAULT_CONFIG);
        state.cart = [];
        saveData();
      }

      // Asegurar fotos por defecto de Spider Gel solo si aún no tiene foto personalizada en la nube
      const spiderProd = state.products.find(p => p.nombre && p.nombre.toLowerCase().includes('spider gel'));
      if (spiderProd && (!spiderProd.imagenURL || spiderProd.imagenURL === 'logo-yolo.png')) {
        spiderProd.imagenURL = "spider-gel-negro.jpg";
        if (!spiderProd.colores || spiderProd.colores.length === 0) {
          spiderProd.colores = [
            { nombre: "Negro Intenso", hex: "#111827", imagenURL: "spider-gel-negro.jpg" },
            { nombre: "Blanco Puro", hex: "#ffffff", imagenURL: "spider-gel-blanco.jpg" },
            { nombre: "Oro Metálico", hex: "#ca8a04", imagenURL: "spider-gel-oro.jpg" },
            { nombre: "Plata Brillo", hex: "#9ca3af", imagenURL: "spider-gel-plata.jpg" }
          ];
        }
      }
    } catch (e) {
      console.error("Error al cargar datos:", e);
      state.products = SEED_PRODUCTS;
      state.config = Object.assign({}, DEFAULT_CONFIG);
      state.cart = [];
    }

    // Cargar perfil de cliente frecuente (persistencia localStorage + sessionStorage)
    try {
      const prof = localStorage.getItem(PROFILE_STORAGE_KEY) || sessionStorage.getItem(PROFILE_STORAGE_KEY);
      if (prof) state.clientProfile = sanitizeClientProfileFields(JSON.parse(prof));
    } catch (e) { }

    refreshCartPricesFromCatalog();
    renderAboutSpacePhoto();
    updateClientStatusBadge();
    autoPrefillCartFromProfile();
    loadEditsFromStorage();
    syncCatalogFromCloud();
  }

  function saveData() {
    try {
      const existing = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      existing.products = state.products;
      existing.orders = state.orders;
      existing.quotes = state.quotes;
      existing.config = state.config;
      existing.cart = state.cart;
      existing.savedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existing));
    } catch (e) {
      console.warn("No se pudo guardar en localStorage:", e);
    }
  }

  function renderAboutSpacePhoto() {
    const banner = document.getElementById('about-banner-box');
    const wrap = document.getElementById('about-space-photo-wrap');
    const img = document.getElementById('about-space-photo-img');
    const cap = document.getElementById('about-space-photo-caption');
    if (!wrap || !img) return;
    const url = String((state.config && state.config.aboutSpacePhotoUrl) || '').trim();
    const caption = String((state.config && state.config.aboutSpacePhotoCaption) || '').trim();
    if (url && url !== 'logo-yolo.png') {
      img.src = resolveImgPath(url);
      wrap.style.display = 'block';
      if (banner) banner.classList.add('has-space-photo');
      if (cap) {
        if (caption) {
          cap.textContent = caption;
          cap.style.display = 'block';
        } else {
          cap.style.display = 'none';
        }
      }
    } else {
      wrap.style.display = 'none';
      if (banner) banner.classList.remove('has-space-photo');
    }
  }

  function pickLatestHistoricRate(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    let best = null;
    let bestFecha = '';
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      if (!item || typeof item !== 'object') continue;
      const avg = Number(item.promedio || item.venta || item.compra || 0);
      const fecha = String(item.fecha || '').slice(0, 10);
      if (avg > 0 && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
        if (!best || fecha >= bestFecha) {
          best = { promedio: avg, fecha };
          bestFecha = fecha;
        }
      }
    }
    return best;
  }

  function formatIsoDateShort(isoStr) {
    const m = String(isoStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}/${m[2]}/${m[1]}` : String(isoStr || '');
  }

  // Consulta en tiempo real de la tasa oficial del BCV (al publicar BCV incluye fecha valor del próximo día hábil + respaldo dolarapi)
  async function fetchLiveBcvRate(forceRefresh = false) {
    try {
      const bcvSyncMode = (state.config && state.config.bcvSyncMode) || 'bcv_direct';
      const usePublishedNext = bcvSyncMode !== 'fecha_valor';
      const noCache = { cache: "no-cache" };

      const [histUsdRes, histEurRes, curUsdRes, curEurRes, parRes] = await Promise.allSettled([
        usePublishedNext ? fetch("https://ve.dolarapi.com/v1/historicos/dolares/oficial", noCache) : Promise.resolve(null),
        usePublishedNext ? fetch("https://ve.dolarapi.com/v1/historicos/euros/oficial", noCache) : Promise.resolve(null),
        fetch("https://ve.dolarapi.com/v1/dolares/oficial", noCache),
        usePublishedNext ? Promise.resolve(null) : fetch("https://ve.dolarapi.com/v1/euros/oficial", noCache),
        fetch("https://ve.dolarapi.com/v1/dolares/paralelo", noCache)
      ]);

      let histUsd = null;
      if (histUsdRes.status === 'fulfilled' && histUsdRes.value && histUsdRes.value.ok) {
        try { histUsd = pickLatestHistoricRate(await histUsdRes.value.json()); } catch (e) {}
      }

      let curUsd = null;
      if (curUsdRes.status === 'fulfilled' && curUsdRes.value && curUsdRes.value.ok) {
        try {
          const d = await curUsdRes.value.json();
          const avg = Number(d.promedio || d.venta || d.compra || 0);
          if (avg > 0) curUsd = { promedio: avg, fecha: String(d.fechaActualizacion || '').slice(0, 10) };
        } catch (e) {}
      }

      let histEur = null;
      if (histEurRes.status === 'fulfilled' && histEurRes.value && histEurRes.value.ok) {
        try { histEur = pickLatestHistoricRate(await histEurRes.value.json()); } catch (e) {}
      }

      let curEur = null;
      if (curEurRes.status === 'fulfilled' && curEurRes.value && curEurRes.value.ok) {
        try {
          const d = await curEurRes.value.json();
          const avg = Number(d.promedio || d.venta || d.compra || 0);
          if (avg > 0) curEur = { promedio: avg, fecha: String(d.fechaActualizacion || '').slice(0, 10) };
        } catch (e) {}
      }

      let liveBcv = 0;
      let liveEur = 0;
      let livePar = 0;
      let liveFechaValor = '';
      let liveSource = 'dolarapi';

      if (usePublishedNext && histUsd && (!curUsd || !curUsd.fecha || histUsd.fecha >= curUsd.fecha)) {
        liveBcv = histUsd.promedio;
        liveFechaValor = histUsd.fecha;
        liveSource = 'bcv.org.ve';
      } else if (curUsd) {
        liveBcv = curUsd.promedio;
        liveFechaValor = curUsd.fecha;
        liveSource = 'dolarapi';
      } else if (histUsd) {
        liveBcv = histUsd.promedio;
        liveFechaValor = histUsd.fecha;
        liveSource = 'bcv.org.ve';
      }

      if (usePublishedNext && histEur && (!curEur || !curEur.fecha || histEur.fecha >= curEur.fecha)) {
        liveEur = histEur.promedio;
      } else if (curEur) {
        liveEur = curEur.promedio;
      } else if (histEur) {
        liveEur = histEur.promedio;
      }

      if (parRes.status === 'fulfilled' && parRes.value && parRes.value.ok) {
        try {
          const d = await parRes.value.json();
          const avg = Number(d.promedio || d.venta || d.compra || 0);
          if (avg > 0) livePar = avg;
        } catch (e) {}
      }

      let changed = false;
      if (liveBcv > 0) {
        state.config.rateBCV = Number(liveBcv.toFixed(4));
        state.config.bcvFechaValor = liveFechaValor;
        state.config.bcvSource = liveSource;
        state.config.rateLastUpdated = new Date().toISOString();
        state.config.isManualRate = false;
        changed = true;
      }
      if (liveEur > 0) {
        state.config.rateBCVEuro = Number(liveEur.toFixed(4));
        changed = true;
      }
      if (livePar > 0) {
        state.config.rateBinance = Number(livePar.toFixed(4));
        changed = true;
      }

      if (changed) {
        saveData();
        refreshCartPricesFromCatalog();
        updateRateDisplay(liveBcv > 0);
        renderProducts();
        updateCartUI();
        if (forceRefresh && liveBcv > 0) {
          const fvNote = liveFechaValor ? ` · Fecha valor ${formatIsoDateShort(liveFechaValor)}` : '';
          showToast(`💵 Tasa BCV Oficial actualizada: Bs. ${liveBcv.toFixed(2)} / $${fvNote}`, "success");
        }
        return;
      }
    } catch (err) {
      console.warn("Tasa BCV obtenida de caché local:", err.message);
    }
    updateRateDisplay(false);
    if (forceRefresh) {
      showToast(`Tasa BCV local activa: Bs. ${Number(state.config.rateBCV || 947.40).toFixed(2)}`, "info");
    }
  }

  function updateRateDisplay(isLive = false) {
    const rate = Number(state.config.rateBCV || 947.40);
    const rateEl = document.getElementById('top-rate-display');
    if (rateEl) {
      const fv = state.config && state.config.bcvFechaValor ? formatIsoDateShort(state.config.bcvFechaValor) : '';
      rateEl.innerHTML = `${isLive ? '🟢' : '💵'} Bs. ${rate.toFixed(2)} / $ ${isLive ? '<span style="font-size:0.7em; opacity:0.85;">(En Vivo BCV)</span>' : ''}`;
      rateEl.style.cursor = 'pointer';
      rateEl.title = fv
        ? `Tasa oficial BCV (Fecha valor: ${fv}). Haz clic para actualizar`
        : 'Tasa oficial BCV. Haz clic para consultar en vivo';
      if (!rateEl.dataset.hasClickListener) {
        rateEl.dataset.hasClickListener = 'true';
        rateEl.addEventListener('click', () => {
          showToast("🔄 Consultando tasa oficial del BCV...", "info");
          fetchLiveBcvRate(true);
        });
      }
    }
  }

  // Rubros / categorías base + rubros personalizados creados desde App Interna
  const DEFAULT_CATEGORIES = [
    'Esmaltes Semipermanentes',
    'Geles',
    'Herramientas',
    'Preparadores',
    'Cejas y Pestañas',
    'Pinceles',
    'Limas',
    'Tips Uñas Jelly y Softgel',
    'Press ON',
    'Uñas Postizas Decoradas',
    'Decoraciones',
    'Kits',
    'Otros'
  ];

  function getAllAvailableCategories() {
    const list = [];
    const seen = new Set();
    const pushUnique = (cat) => {
      const clean = String(cat || '').trim();
      if (!clean) return;
      const k = clean.toLowerCase();
      if (!seen.has(k)) {
        seen.add(k);
        list.push(clean);
      }
    };
    DEFAULT_CATEGORIES.forEach(pushUnique);
    if (state.config && Array.isArray(state.config.customCategories)) {
      state.config.customCategories.forEach(pushUnique);
    }
    (state.products || []).forEach(p => { if (p && p.categoria) pushUnique(p.categoria); });
    return list;
  }

  function sanitizeCategoryNameWeb(raw) {
    return String(raw || '')
      .replace(/[<>"'`\\]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40);
  }

  function normalizeCategoryKeyWeb(name) {
    return String(name || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  async function addCustomCategoryFromWebEditor(rawName) {
    const clean = sanitizeCategoryNameWeb(rawName);
    if (clean.length < 2) {
      showToast('Escribe un nombre de rubro válido (mínimo 2 letras).', 'error');
      return null;
    }
    const existingAll = getAllAvailableCategories();
    const normNew = normalizeCategoryKeyWeb(clean);
    if (existingAll.some(c => normalizeCategoryKeyWeb(c) === normNew)) {
      showToast(`El rubro "${clean}" ya existe en tu catálogo.`, 'info');
      return existingAll.find(c => normalizeCategoryKeyWeb(c) === normNew) || clean;
    }
    const currentCustom = Array.isArray(state.config.customCategories) ? state.config.customCategories.slice() : [];
    if (currentCustom.length >= 30) {
      showToast('Se alcanzó el límite seguro de 30 rubros personalizados.', 'error');
      return null;
    }
    currentCustom.push(clean);
    state.config.customCategories = currentCustom;
    saveData();
    populateEditorCategorySelect(clean);
    const res = await callCloudApi('update_config', {
      key: 'CUSTOM_CATEGORIES_JSON',
      value: JSON.stringify(currentCustom)
    }, 'POST');
    showToast(
      (res && res.success)
        ? `☁️ Rubro "${clean}" guardado en la nube y listo para usar.`
        : `🏷️ Rubro "${clean}" agregado localmente.`,
      'success'
    );
    return clean;
  }

  function populateEditorCategorySelect(selectedVal = '') {
    const sel = document.getElementById('pe-input-cat');
    if (!sel) return;
    const prevVal = selectedVal || sel.value;
    const cats = getAllAvailableCategories();
    sel.innerHTML = cats.map(c => {
      const safe = escapeHtmlInline(c);
      return `<option value="${safe}">${safe}</option>`;
    }).join('');
    if (prevVal && cats.includes(prevVal)) {
      sel.value = prevVal;
    }
  }

  // Generador de códigos de producto (SKU) automáticos, únicos e irrepetibles
  function generateUniqueProductSKU(category, currentProducts = state.products) {
    const prefixes = {
      'Esmaltes Semipermanentes': 'ESM',
      'Preparadores': 'PREP',
      'Cejas y Pestañas': 'CEJ',
      'Press ON': 'PON',
      'Uñas Postizas Decoradas': 'UPO',
      'Pinceles': 'PIN',
      'Limas': 'LIM',
      'Tips Uñas Jelly y Softgel': 'TIP',
      'Tips Uñas Jelly/softgel': 'TIP',
      'Geles': 'GEL',
      'Decoraciones': 'DEC',
      'Herramientas': 'HER',
      'Otros': 'YOLO',
      'Esmaltes': 'ESM',
      'Kits': 'KIT'
    };
    let prefix = prefixes[category];
    if (!prefix) {
      const ascii = String(category || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z]/g, '')
        .toUpperCase()
        .slice(0, 3);
      prefix = ascii.length >= 2 ? ascii : 'YOLO';
    }

    const existingNums = (currentProducts || [])
      .map(p => {
        const s = (p.sku || p.id || '').toUpperCase();
        if (s.startsWith(prefix + '-')) {
          const n = parseInt(s.replace(prefix + '-', ''), 10);
          return isNaN(n) ? null : n;
        }
        return null;
      })
      .filter(n => n !== null);

    const maxNum = existingNums.length > 0 ? Math.max(...existingNums) : 0;
    let nextNum = maxNum + 1;
    let generatedSKU = `${prefix}-${String(nextNum).padStart(3, '0')}`;

    while ((currentProducts || []).some(p =>
      (p.sku && p.sku.toUpperCase() === generatedSKU) ||
      (p.id && p.id.toUpperCase() === generatedSKU) ||
      (p.id && p.id.toUpperCase() === ('TY-' + generatedSKU))
    )) {
      nextNum++;
      generatedSKU = `${prefix}-${String(nextNum).padStart(3, '0')}`;
    }

    return generatedSKU;
  }

  function generateUniqueProductId(currentProducts = state.products) {
    const existingIds = new Set();
    let maxNum = 0;
    (currentProducts || []).forEach(p => {
      const pid = String((p && p.id) || '').trim();
      if (!pid) return;
      existingIds.add(pid.toUpperCase());
      const m = pid.match(/^TY-PROD-(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (!isNaN(n) && n > maxNum) maxNum = n;
      }
    });
    let nextNum = maxNum + 1;
    let candidate = `TY-PROD-${String(nextNum).padStart(3, '0')}`;
    while (existingIds.has(candidate.toUpperCase())) {
      nextNum++;
      candidate = `TY-PROD-${String(nextNum).padStart(3, '0')}`;
    }
    return candidate;
  }

  function normalizeClientPhoneDigits(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (digits.length > 10 && digits.startsWith('58')) return digits.slice(2);
    if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
    return digits;
  }

  function hashClientPin(phone, rawPin) {
    const normPhone = normalizeClientPhoneDigits(phone);
    const cleanPin = String(rawPin || '').trim();
    return 'csha256:' + sha256Hex(`TY_YOLO_CLIENT_V30:${normPhone}:${cleanPin}`);
  }

  function openClientIdb() {
    return new Promise((resolve) => {
      try {
        if (typeof indexedDB === 'undefined') { resolve(null); return; }
        const req = indexedDB.open('TiendasYoloClientDB', 1);
        req.onupgradeneeded = (ev) => {
          const db = ev.target.result;
          if (!db.objectStoreNames.contains('session')) {
            db.createObjectStore('session', { keyPath: 'k' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }

  function saveClientSessionDurable(profile, keepSignedIn = true) {
    const cleanProfile = sanitizeClientProfileFields(profile);
    const payload = Object.assign({}, cleanProfile, {
      keepSignedIn: keepSignedIn !== false,
      lastLoginAt: new Date().toISOString()
    });
    state.clientProfile = payload;
    try {
      const json = JSON.stringify(payload);
      if (keepSignedIn !== false) {
        localStorage.setItem(PROFILE_STORAGE_KEY, json);
        localStorage.setItem(CLIENT_SESSION_KEY, JSON.stringify({
          phone: payload.phone || '',
          clientToken: payload.clientToken || '',
          pinHash: payload.clientToken ? '' : (payload.pinHash || ''),
          keepSignedIn: true,
          savedAt: payload.lastLoginAt
        }));
        sessionStorage.removeItem(PROFILE_STORAGE_KEY);
      } else {
        sessionStorage.setItem(PROFILE_STORAGE_KEY, json);
        localStorage.removeItem(PROFILE_STORAGE_KEY);
        localStorage.removeItem(CLIENT_SESSION_KEY);
      }
    } catch (e) {}

    // Espejo en IndexedDB en segundo plano (nunca bloquea la UI ni falla en file://)
    openClientIdb().then(db => {
      if (!db) return;
      try {
        const tx = db.transaction('session', 'readwrite');
        const store = tx.objectStore('session');
        if (keepSignedIn !== false) store.put({ k: 'active_profile', v: payload });
        else store.delete('active_profile');
      } catch (e) {}
    }).catch(() => {});
  }

  function clearClientSessionDurable() {
    state.clientProfile = null;
    state.clientCloudOrders = [];
    try {
      localStorage.removeItem(PROFILE_STORAGE_KEY);
      localStorage.removeItem(CLIENT_SESSION_KEY);
      sessionStorage.removeItem(PROFILE_STORAGE_KEY);
    } catch (e) {}
    openClientIdb().then(db => {
      if (!db) return;
      try {
        const tx = db.transaction('session', 'readwrite');
        tx.objectStore('session').delete('active_profile');
      } catch (e) {}
    }).catch(() => {});
  }

  async function restoreClientSessionFromDurableStorage() {
    if (!state.clientProfile) {
      try {
        const db = await openClientIdb();
        if (db) {
          const rec = await new Promise((resolve) => {
            try {
              const tx = db.transaction('session', 'readonly');
              const req = tx.objectStore('session').get('active_profile');
              req.onsuccess = () => resolve(req.result || null);
              req.onerror = () => resolve(null);
            } catch (e) { resolve(null); }
          });
          if (rec && rec.v && rec.v.name) {
            state.clientProfile = sanitizeClientProfileFields(rec.v);
            try { localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(state.clientProfile)); } catch (e) {}
            updateClientStatusBadge();
            autoPrefillCartFromProfile();
          }
        }
      } catch (e) {}
    }

    // Sincronización silenciosa en la nube para mantener pedidos y nivel VIP al día
    if (state.clientProfile && state.clientProfile.phone) {
      syncClientSessionFromCloudSilent();
    }
  }

  async function syncClientSessionFromCloudSilent() {
    if (!state.clientProfile || !state.clientProfile.phone) return;
    try {
      const res = await callCloudApi('client_session_sync', {
        phone: state.clientProfile.phone,
        clientToken: state.clientProfile.clientToken || '',
        pinHash: state.clientProfile.clientToken ? '' : (state.clientProfile.pinHash || '')
      }, 'POST');
      if (res && res.success && res.data && res.data.authenticated && res.data.client) {
        const nextTok = res.data.clientToken || state.clientProfile.clientToken || '';
        const merged = Object.assign({}, state.clientProfile, res.data.client, {
          clientToken: nextTok,
          pinHash: nextTok ? '' : (state.clientProfile.pinHash || '')
        });
        await saveClientSessionDurable(merged, state.clientProfile.keepSignedIn !== false);
        if (Array.isArray(res.data.orders)) {
          state.clientCloudOrders = res.data.orders;
        }
        updateClientStatusBadge();
        autoPrefillCartFromProfile();
        updateCartUI();
      }
    } catch (e) {}
  }

  function autoPrefillCartFromProfile(force = false) {
    if (!state.clientProfile || !state.clientProfile.name) return;
    const setIf = (id, val) => {
      const el = document.getElementById(id);
      if (el && val && (force || !String(el.value || '').trim())) {
        el.value = val;
      }
    };
    setIf('cart-client-name', stripSheetApostrophe(state.clientProfile.name));
    setIf('cart-client-phone', cleanPhoneDisplay(state.clientProfile.phone));
    setIf('cart-client-salon', stripSheetApostrophe(state.clientProfile.salon));
    setIf('cart-client-delivery-address', stripSheetApostrophe(state.clientProfile.address));
    setIf('cart-delivery-address', stripSheetApostrophe(state.clientProfile.address));
    if (state.clientProfile.gpsCoords) {
      const coordsInput = document.getElementById('cart-delivery-coords');
      if (coordsInput && (force || !String(coordsInput.value || '').trim())) {
        coordsInput.value = state.clientProfile.gpsCoords;
        if (typeof window.updateDeliveryDistanceCalc === 'function') {
          window.updateDeliveryDistanceCalc();
        } else if (typeof updateDeliveryDistanceCalc === 'function') {
          updateDeliveryDistanceCalc();
        }
      }
    }
  }

  function updateClientStatusBadge() {
    const badge = document.getElementById('header-user-status');
    const accBtn = document.getElementById('btn-open-account');
    const mAccBtn = document.getElementById('btn-m-account');
    const autofillBtn = document.getElementById('btn-cart-autofill');
    const guestBanner = document.getElementById('cart-guest-login-banner');

    if (state.clientProfile && state.clientProfile.name) {
      const firstName = state.clientProfile.name.trim().split(/\s+/)[0];
      if (badge) badge.textContent = `🟢 ${firstName}`;
      if (accBtn) accBtn.classList.add('is-logged-in');
      if (mAccBtn) {
        mAccBtn.classList.add('is-logged-in');
        const lbl = mAccBtn.querySelector('.m-nav-label');
        if (lbl) lbl.textContent = firstName.slice(0, 10);
      }
      if (autofillBtn) autofillBtn.style.display = 'inline-block';
      if (guestBanner) guestBanner.style.display = 'none';
    } else {
      if (badge) badge.textContent = 'Entrar';
      if (accBtn) accBtn.classList.remove('is-logged-in');
      if (mAccBtn) {
        mAccBtn.classList.remove('is-logged-in');
        const lbl = mAccBtn.querySelector('.m-nav-label');
        if (lbl) lbl.textContent = 'Mi Cuenta';
      }
      if (autofillBtn) autofillBtn.style.display = 'none';
      if (guestBanner) guestBanner.style.display = 'flex';
    }
  }

  // ============================================================================
  // REGISTRO DE SERVICE WORKER & PWA INSTALL PROMPT
  // ============================================================================
  function initPwaSupport() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js')
          .then(reg => console.log('🌸 PWA Service Worker activo:', reg.scope))
          .catch(err => console.warn('PWA SW registro opcional:', err));
      });
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      state.deferredPwaPrompt = e;
      const installBtn = document.getElementById('btn-install-pwa');
      if (installBtn) {
        installBtn.style.display = 'inline-flex';
      }
    });

    window.addEventListener('appinstalled', () => {
      console.log('🌸 Tiendas Yolo instalada con éxito como PWA');
      state.deferredPwaPrompt = null;
      const installBtn = document.getElementById('btn-install-pwa');
      if (installBtn) installBtn.style.display = 'none';
      showToast("¡Tiendas Yolo® instalada en tu teléfono!", "success");
    });
  }

  function handlePwaInstallClick() {
    if (state.deferredPwaPrompt) {
      state.deferredPwaPrompt.prompt();
      state.deferredPwaPrompt.userChoice.then(choiceResult => {
        if (choiceResult.outcome === 'accepted') {
          console.log('El usuario aceptó instalar la app');
        }
        state.deferredPwaPrompt = null;
      });
    } else {
      // Abrir modal explicativo para iPhone o navegadores estándar
      const modal = document.getElementById('modal-pwa-install-guide');
      if (modal) modal.style.display = 'flex';
    }
  }

  // ============================================================================
  // RENDERIZADO DE CATEGORÍAS & PRODUCTOS
  // ============================================================================
  function getCategories() {
    const cats = new Set();
    state.products.forEach(p => {
      if (p.activo !== 'NO' && p.categoria) cats.add(p.categoria);
    });
    return Array.from(cats);
  }

  function renderCategories() {
    const container = document.getElementById('categories-container');
    if (!container) return;

    const categories = getCategories();
    const allCount = state.products.filter(p => p.activo !== 'NO').length;

    let html = `
      <button class="category-chip ${state.activeCategory === 'all' ? 'active' : ''}" data-category="all">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:middle; margin-right:4px;"><rect x="3" y="3" width="7" height="7"></rect><rect x="14" y="3" width="7" height="7"></rect><rect x="14" y="14" width="7" height="7"></rect><rect x="3" y="14" width="7" height="7"></rect></svg>
        Todos los Insumos <span class="chip-count">${allCount}</span>
      </button>
    `;

    categories.forEach(cat => {
      const count = state.products.filter(p => p.activo !== 'NO' && p.categoria === cat).length;
      const icon = getCategoryIcon(cat);
      const safeCat = escapeHtmlInline(cat);
      html += `
        <button class="category-chip ${state.activeCategory === cat ? 'active' : ''}" data-category="${safeCat}">
          ${icon} ${safeCat} <span class="chip-count">${count}</span>
        </button>
      `;
    });

    container.innerHTML = html;

    container.querySelectorAll('.category-chip').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeCategory = btn.dataset.category;
        renderCategories();
        renderProducts();
      });
    });
  }

  function getCategoryIcon(cat) {
    const wrap = (svgPath) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="display:inline-block; vertical-align:middle; margin-right:4px;">${svgPath}</svg>`;
    const map = {
      'Esmaltes Semipermanentes': wrap('<path d="M12 2a4 4 0 0 0-4 4v3h8V6a4 4 0 0 0-4-4z"></path><rect x="6" y="9" width="12" height="13" rx="2"></rect><line x1="12" y1="13" x2="12" y2="18"></line>'),
      'Preparadores': wrap('<path d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"></path>'),
      'Cejas y Pestañas': wrap('<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"></path><circle cx="12" cy="12" r="2.5"></circle>'),
      'Press ON': wrap('<rect x="7" y="3" width="10" height="18" rx="5"></rect><line x1="7" y1="13" x2="17" y2="13"></line>'),
      'Uñas Postizas Decoradas': wrap('<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>'),
      'Pinceles': wrap('<path d="M18.37 2.63L14 7l3 3 4.37-4.37a2.12 2.12 0 1 0-3-3z"></path><path d="M9 12l-7 7v3h3l7-7"></path><path d="M13 8l3 3"></path>'),
      'Limas': wrap('<line x1="4" y1="20" x2="20" y2="4"></line><line x1="9" y1="15" x2="15" y2="9"></line>'),
      'Tips Uñas Jelly y Softgel': wrap('<path d="M6 3h12l4 6-10 12L2 9z"></path>'),
      'Geles': wrap('<path d="M10 2v7.31a6 6 0 1 0 4 0V2z"></path><line x1="8" y1="2" x2="16" y2="2"></line>'),
      'Decoraciones': wrap('<circle cx="12" cy="12" r="4"></circle><line x1="12" y1="2" x2="12" y2="4"></line><line x1="12" y1="20" x2="12" y2="22"></line><line x1="4.93" y1="4.93" x2="6.34" y2="6.34"></line><line x1="17.66" y1="17.66" x2="19.07" y2="19.07"></line><line x1="2" y1="12" x2="4" y2="12"></line><line x1="20" y1="12" x2="22" y2="12"></line>'),
      'Herramientas': wrap('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path>'),
      'Kits': wrap('<rect x="3" y="8" width="18" height="13" rx="2"></rect><path d="M12 8v13"></path><path d="M3 13h18"></path><path d="M12 8a3 3 0 1 0-3-3 3 3 0 0 0 3 3z"></path><path d="M12 8a3 3 0 1 1 3-3 3 3 0 0 1-3 3z"></path>')
    };
    return map[cat] || wrap('<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"></polygon>');
  }

  // ============================================================================
  // FILTRO DINÁMICO DE TONOS / COLORES (TODOS LOS RUBROS DEL CATÁLOGO)
  // ============================================================================
  function normalizeToneKey(str) {
    return String(str || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  function isLightHexColor(hex) {
    const clean = String(hex || '').replace('#', '').trim();
    if (clean.length !== 6 && clean.length !== 3) return false;
    const full = clean.length === 3
      ? clean.split('').map(c => c + c).join('')
      : clean;
    const r = parseInt(full.slice(0, 2), 16);
    const g = parseInt(full.slice(2, 4), 16);
    const b = parseInt(full.slice(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return false;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 215;
  }

  function getDynamicCatalogTones() {
    const toneMap = new Map();
    const activeProds = (state.products || []).filter(p => p.activo !== 'NO');

    activeProds.forEach(p => {
      if (!Array.isArray(p.colores) || p.colores.length === 0) return;
      const seenInProd = new Set();
      p.colores.forEach(c => {
        if (!c) return;
        const name = String(c.nombre || '').trim();
        const hex = String(c.hex || '#d585ac').trim().toLowerCase();
        const normName = normalizeToneKey(name);
        const key = normName || hex;
        if (!key) return;

        if (!toneMap.has(key)) {
          toneMap.set(key, {
            id: key,
            name: name || hex.toUpperCase(),
            hex: hex.startsWith('#') ? hex : '#d585ac',
            count: 0
          });
        }
        if (!seenInProd.has(key)) {
          toneMap.get(key).count += 1;
          seenInProd.add(key);
        }
      });
    });

    return Array.from(toneMap.values());
  }

  function escapeHtmlInline(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')
      .replace(/`/g, '&#96;');
  }

  function hasCustomMainPhoto(prod) {
    const u = String((prod && prod.imagenURL) || '').trim();
    if (!u) return false;
    const lower = u.toLowerCase();
    return lower !== 'logo-yolo.png' &&
      lower !== 'logo-yolo.jpeg' &&
      lower !== 'assets/logo-yolo.png' &&
      lower !== 'assets/logo-yolo.jpeg';
  }

  function getDefaultProductCoverUrl(prod) {
    if (!prod) return 'logo-yolo.png';
    if (hasCustomMainPhoto(prod)) return prod.imagenURL;
    if (Array.isArray(prod.colores)) {
      const firstToneWithImg = prod.colores.find(c => c && hasCustomMainPhoto({ imagenURL: c.imagenURL }));
      if (firstToneWithImg) return firstToneWithImg.imagenURL;
    }
    return prod.imagenURL || 'logo-yolo.png';
  }

  function getEffectiveSelectedToneIdx(prod) {
    if (!prod || !Array.isArray(prod.colores) || prod.colores.length === 0) return -1;
    const explicit = state.selectedColors[prod.id];
    if (explicit !== undefined && explicit !== null && explicit >= 0 && prod.colores[explicit]) {
      return explicit;
    }
    if (state.activeColorFilter && state.activeColorFilter !== 'all') {
      const matchIdx = prod.colores.findIndex(c => {
        const n = normalizeToneKey(c.nombre || '');
        const h = String(c.hex || '').toLowerCase().trim();
        return n === state.activeColorFilter || h === state.activeColorFilter;
      });
      if (matchIdx >= 0) return matchIdx;
    }
    return -1;
  }

  function getProductAllPhotos(prod) {
    if (!prod) return [];
    const list = [];
    const seen = new Set();

    const addPhoto = (url, label, toneIdx = -1, hex = '', isMain = false) => {
      const clean = String(url || '').trim();
      if (!clean) return;
      const resolved = resolveImgPath(clean);
      if (seen.has(resolved)) {
        // Si un tono usa la misma imagen de una vista de galería (NO la foto principal), vincular su toneIdx
        const existing = list.find(item => item.resolved === resolved);
        if (existing && !existing.isMain && toneIdx >= 0 && existing.toneIdx < 0) {
          existing.toneIdx = toneIdx;
          existing.hex = hex;
          existing.label = label;
        }
        return;
      }
      seen.add(resolved);
      list.push({ url: clean, resolved, label, toneIdx, hex, isMain });
    };

    // Conservar siempre la Foto Principal cargada arriba como primera imagen
    if (hasCustomMainPhoto(prod)) {
      addPhoto(prod.imagenURL, 'Foto principal', -1, '', true);
    }

    if (Array.isArray(prod.galeria)) {
      prod.galeria.forEach((gUrl, idx) => {
        addPhoto(gUrl, `Vista ${idx + 2}`, -1, '', false);
      });
    }

    if (Array.isArray(prod.colores)) {
      prod.colores.forEach((c, idx) => {
        if (c && c.imagenURL) {
          addPhoto(c.imagenURL, `Tono: ${c.nombre || ('#' + (idx + 1))}`, idx, c.hex || '#d585ac', false);
        }
      });
    }

    if (list.length === 0) {
      addPhoto(prod.imagenURL || 'logo-yolo.png', 'Foto principal', -1, '', true);
    }

    return list;
  }

  function renderColorFilterBar() {
    const container = document.getElementById('color-filter-container');
    if (!container) return;
    const barWrapper = container.closest('.color-filter-bar');

    const dynamicTones = getDynamicCatalogTones();
    if (dynamicTones.length === 0) {
      state.activeColorFilter = 'all';
      if (barWrapper) barWrapper.style.display = 'none';
      return;
    }
    if (barWrapper) barWrapper.style.display = 'flex';

    if (state.activeColorFilter !== 'all' && !dynamicTones.some(t => t.id === state.activeColorFilter)) {
      state.activeColorFilter = 'all';
    }

    let html = `
      <button type="button" class="btn-filter-color-all ${state.activeColorFilter === 'all' ? 'active' : ''}" data-color="all">
        Todos
      </button>
    `;

    dynamicTones.forEach(c => {
      const isActive = state.activeColorFilter === c.id;
      const lightCls = isLightHexColor(c.hex) ? 'is-light-color' : '';
      html += `
        <button type="button"
                class="btn-filter-color-dot ${lightCls} ${isActive ? 'active' : ''}"
                style="background-color: ${sanitizeCssColor(c.hex)};"
                data-color="${escapeHtmlInline(c.id)}"
                title="${escapeHtmlInline(c.name)} (${Number(c.count || 0)})">
        </button>
      `;
    });

    container.innerHTML = html;

    container.querySelectorAll('[data-color]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.activeColorFilter = btn.dataset.color;
        if (state.activeColorFilter === 'all') {
          state.selectedColors = {};
        }
        renderColorFilterBar();
        renderProducts();
      });
    });
  }

  function getFilteredProducts() {
    let prods = state.products.filter(p => p.activo !== 'NO');

    if (state.activeCategory !== 'all') {
      prods = prods.filter(p => p.categoria === state.activeCategory);
    }

    if (state.activeColorFilter && state.activeColorFilter !== 'all') {
      const cFilter = state.activeColorFilter.toLowerCase();
      prods = prods.filter(p => {
        if (p.colores && Array.isArray(p.colores)) {
          const matched = p.colores.some(c => {
            const h = String(c.hex || '').toLowerCase().trim();
            const n = normalizeToneKey(c.nombre || '');
            return n === cFilter || h === cFilter || (n && n.includes(cFilter));
          });
          if (matched) return true;
        }
        const text = normalizeToneKey(`${p.nombre || ''} ${p.descripcion || ''}`);
        return cFilter.length >= 3 && text.includes(cFilter);
      });
    }

    if (state.searchQuery.trim() !== '') {
      const q = state.searchQuery.toLowerCase().trim();
      prods = prods.filter(p =>
        (p.nombre && p.nombre.toLowerCase().includes(q)) ||
        (p.descripcion && p.descripcion.toLowerCase().includes(q)) ||
        (p.categoria && p.categoria.toLowerCase().includes(q)) ||
        (p.sku && p.sku.toLowerCase().includes(q)) ||
        (Array.isArray(p.colores) && p.colores.some(c => String(c.nombre || '').toLowerCase().includes(q)))
      );
    }

    if (state.sortCriteria === 'price-asc') {
      prods.sort((a, b) => getPublicBcvPrice(a.precioUSD) - getPublicBcvPrice(b.precioUSD));
    } else if (state.sortCriteria === 'price-desc') {
      prods.sort((a, b) => getPublicBcvPrice(b.precioUSD) - getPublicBcvPrice(a.precioUSD));
    } else if (state.sortCriteria === 'name-asc') {
      prods.sort((a, b) => (a.nombre || '').localeCompare(b.nombre || ''));
    } else if (state.sortCriteria === 'stock-desc') {
      prods.sort((a, b) => Number(b.stockActual || 0) - Number(a.stockActual || 0));
    } else {
      prods.sort((a, b) => (b.destacado === 'SI' ? 1 : 0) - (a.destacado === 'SI' ? 1 : 0));
    }

    return prods;
  }

  function renderProducts() {
    const grid = document.getElementById('products-grid-container');
    const countEl = document.getElementById('catalog-products-count');
    if (!grid) return;

    const prods = getFilteredProducts();

    if (countEl) {
      countEl.textContent = `${prods.length} insumos disponibles`;
    }

    if (prods.length === 0) {
      grid.innerHTML = `
        <div class="empty-state-card" style="grid-column: 1 / -1; padding: 40px; text-align: center;">
          <span style="font-size: 3rem;">🔍</span>
          <h4 style="font-family: var(--font-serif); margin-top: 10px; color: var(--ty-primary);">No encontramos insumos</h4>
          <p style="color: var(--text-muted); font-size: 0.85rem;">Prueba buscando otra palabra clave o selecciona otra categoría o tono.</p>
          <button class="btn-secondary" style="margin-top: 14px;" id="btn-reset-filters">Ver todos los productos</button>
        </div>
      `;
      const resetBtn = document.getElementById('btn-reset-filters');
      if (resetBtn) {
        resetBtn.addEventListener('click', () => {
          state.activeCategory = 'all';
          state.activeColorFilter = 'all';
          state.selectedColors = {};
          state.searchQuery = '';
          const sInput = document.getElementById('global-search-input');
          if (sInput) sInput.value = '';
          renderCategories();
          renderColorFilterBar();
          renderProducts();
        });
      }
      return;
    }

    const storeRate = getStoreRate();

    grid.innerHTML = prods.map(p => {
      const baseUSD = getPublicPrice(p.precioUSD);
      const priceBs = Math.round(baseUSD * storeRate * 100) / 100;
      const isFeatured = p.destacado === 'SI';
      const selectedColorIdx = getEffectiveSelectedToneIdx(p);
      const selectedColor = (selectedColorIdx >= 0 && p.colores && p.colores[selectedColorIdx]) ? p.colores[selectedColorIdx] : null;
      const effectiveImg = (selectedColor && selectedColor.imagenURL)
        ? selectedColor.imagenURL
        : getDefaultProductCoverUrl(p);
      const imgSrc = resolveImgPath(effectiveImg);
      const qty = state.cardQuantities[p.id] || 1;
      const isOutOfStock = Number(p.stockActual || 0) <= 0;
      const totalPhotos = getProductAllPhotos(p).length;

      const safeProdId = escapeHtmlInline(p.id);
      const safeProdName = escapeHtmlInline(p.nombre);
      const safeProdCat = escapeHtmlInline(p.categoria || 'Insumo');
      const safeProdDesc = escapeHtmlInline(p.descripcion || '');
      const safeImgSrc = sanitizeUrlAttr(imgSrc);

      return `
        <article class="product-card ${isOutOfStock ? 'card-out-of-stock' : ''}" data-product-id="${safeProdId}">
          
          <!-- OVERLAY DE MODO EDICIÓN DUEÑA -->
          <div class="card-edit-overlay">
            <button type="button" class="btn-edit-card-action" onclick="event.stopPropagation(); window.YoloApp.openEditProduct('${safeProdId}')" title="Editar Producto">✏️</button>
            <button type="button" class="btn-edit-card-action" onclick="event.stopPropagation(); window.YoloApp.quickChangePhoto('${safeProdId}')" title="Cambiar Foto (1080×1080)">🖼️</button>
            <button type="button" class="btn-edit-card-action" onclick="event.stopPropagation(); window.YoloApp.deleteProduct('${safeProdId}')" title="Eliminar Producto">🗑️</button>
          </div>

          <div class="product-image-container" onclick="window.YoloApp.openProductLightbox('${safeProdId}')" title="Toca para ampliar y ver detalles">
            ${(isFeatured && !isOutOfStock) ? '<span class="badge-tag featured">⭐ Destacado</span>' : ''}
            <img src="${safeImgSrc}" alt="${safeProdName}" class="product-img" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='logo-yolo.png'">
            ${isOutOfStock ? `
              <div class="sold-out-overlay" aria-hidden="true">
                <div class="sold-out-ribbon-wrap">
                  <span class="sold-out-ribbon">AGOTADO</span>
                </div>
              </div>
            ` : ''}
            <span class="product-zoom-badge" aria-hidden="true">🔍</span>
            ${totalPhotos > 1 ? `<span class="product-gallery-badge">📷 ${totalPhotos}</span>` : ''}
          </div>

          <div class="product-details">
            <span class="product-category">${safeProdCat}</span>
            <h4 class="product-title product-title-clickable" title="${safeProdName}" onclick="window.YoloApp.openProductLightbox('${safeProdId}')">${safeProdName}</h4>
            <p class="product-desc">${safeProdDesc}</p>
            ${(p.colores && p.colores.length > 0) ? `
              <div class="product-swatches-row">
                <span class="swatch-label">${selectedColor ? `Tono: <strong>${escapeHtmlInline(selectedColor.nombre)}</strong>` : `Tonos: <strong>${p.colores.length} ${p.colores.length === 1 ? 'disponible' : 'disponibles'}</strong>`}</span>
                <div class="swatches-dots">
                  ${p.colores.map((c, idx) => `
                    <button type="button" class="swatch-dot ${isLightHexColor(c.hex) ? 'is-light-color' : ''} ${selectedColorIdx === idx ? 'active' : ''}" 
                            style="background-color: ${sanitizeCssColor(c.hex)};" 
                            title="${escapeHtmlInline(c.nombre)}" 
                            onclick="window.YoloApp.selectProductColor('${safeProdId}', ${idx}, event)">
                    </button>
                  `).join('')}
                </div>
              </div>
            ` : ''}

            <div class="product-price-row" onclick="if (document.body.classList.contains('editor-mode-active')) { window.YoloApp.openEditProduct('${safeProdId}', true); } else { window.YoloApp.openProductLightbox('${safeProdId}'); }" title="">
              <span class="price-bs-primary">${formatBsVE(priceBs)}</span>
              <span class="price-usd-ref">${formatRefUsd(baseUSD)}</span>
            </div>

            <div class="product-card-actions-wrapper ${isOutOfStock ? 'is-sold-out-actions' : ''}">
              ${isOutOfStock ? `
                <button type="button" class="btn-add-cart-primary btn-sold-out-pill" disabled aria-disabled="true">
                  <span>Agotado</span>
                </button>
              ` : `
                <div class="card-qty-stepper">
                  <button type="button" class="btn-stepper" onclick="window.YoloApp.adjustCardQty('${safeProdId}', -1)">-</button>
                  <span class="stepper-val" id="stepper-val-${safeProdId}">${qty}</span>
                  <button type="button" class="btn-stepper" onclick="window.YoloApp.adjustCardQty('${safeProdId}', 1)">+</button>
                </div>
                <button class="btn-add-cart-primary" onclick="window.YoloApp.addToCart('${safeProdId}')">
                  <span>🛒 Agregar</span>
                </button>
              `}
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  // ============================================================================
  // VISOR AMPLIADO / DETALLE DEL PRODUCTO (LIGHTBOX + CARRUSEL + ZOOM)
  // ============================================================================
  const lightboxState = {
    prodId: null,
    photos: [],
    currentIdx: 0,
    qty: 1,
    zoomed: false,
    touchStartX: 0
  };

  function updateLightboxPhotoView() {
    const imgEl = document.getElementById('plb-main-img');
    const stageEl = document.getElementById('plb-stage');
    const counterEl = document.getElementById('plb-counter');
    const prevBtn = document.getElementById('plb-prev-btn');
    const nextBtn = document.getElementById('plb-next-btn');
    const captionEl = document.getElementById('plb-photo-caption');
    const zoomBtn = document.getElementById('plb-zoom-btn');
    const thumbsEl = document.getElementById('plb-thumbs-strip');

    const photos = lightboxState.photos;
    const total = photos.length;
    if (!total) return;

    const idx = ((lightboxState.currentIdx % total) + total) % total;
    lightboxState.currentIdx = idx;
    const cur = photos[idx];

    lightboxState.zoomed = false;
    if (stageEl) {
      stageEl.classList.remove('is-zoomed');
      stageEl.scrollTop = 0;
      stageEl.scrollLeft = 0;
    }
    if (zoomBtn) zoomBtn.textContent = '🔍 Zoom';

    if (imgEl) {
      imgEl.src = cur.resolved;
      imgEl.onerror = function () { this.onerror = null; this.src = 'logo-yolo.png'; };
    }

    if (counterEl) {
      counterEl.style.display = total > 1 ? 'inline-block' : 'none';
      counterEl.textContent = `${idx + 1} / ${total}`;
    }
    if (prevBtn) prevBtn.style.display = total > 1 ? 'flex' : 'none';
    if (nextBtn) nextBtn.style.display = total > 1 ? 'flex' : 'none';

    if (captionEl) {
      if (cur.label && (total > 1 || cur.toneIdx >= 0)) {
        captionEl.textContent = cur.label;
        captionEl.style.display = 'inline-block';
      } else {
        captionEl.style.display = 'none';
      }
    }

    if (thumbsEl) {
      thumbsEl.querySelectorAll('.plb-thumb-btn').forEach((btn, bIdx) => {
        const isActive = bIdx === idx;
        btn.classList.toggle('active', isActive);
        if (isActive && typeof btn.scrollIntoView === 'function') {
          btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
      });
    }

    // Si esta foto corresponde a un tono, sincronizar selección
    if (cur.toneIdx >= 0 && lightboxState.prodId) {
      window.YoloApp.selectProductColor(lightboxState.prodId, cur.toneIdx);
      const prod = state.products.find(p => p.id === lightboxState.prodId);
      if (prod && prod.colores && prod.colores[cur.toneIdx]) {
        const toneLbl = document.getElementById('plb-selected-tone');
        if (toneLbl) toneLbl.textContent = prod.colores[cur.toneIdx].nombre;
        const dotsWrap = document.getElementById('plb-swatches-dots');
        if (dotsWrap) {
          dotsWrap.querySelectorAll('.swatch-dot').forEach((d, dIdx) => {
            d.classList.toggle('active', dIdx === cur.toneIdx);
          });
        }
      }
    }
  }

  function openProductLightbox(prodId) {
    const prod = state.products.find(p => p.id === prodId);
    if (!prod) return;

    const modal = document.getElementById('modal-product-lightbox');
    if (!modal) return;

    const photos = getProductAllPhotos(prod);
    lightboxState.prodId = prod.id;
    lightboxState.photos = photos;
    lightboxState.qty = state.cardQuantities[prod.id] || 1;

    const selectedToneIdx = getEffectiveSelectedToneIdx(prod);
    let startIdx = 0;
    if (selectedToneIdx >= 0 && Array.isArray(prod.colores) && prod.colores[selectedToneIdx]) {
      const toneUrl = resolveImgPath(prod.colores[selectedToneIdx].imagenURL || '');
      const foundIdx = photos.findIndex(ph => ph.toneIdx === selectedToneIdx || (toneUrl && ph.resolved === toneUrl));
      if (foundIdx >= 0) startIdx = foundIdx;
    }
    lightboxState.currentIdx = startIdx;

    const baseUSD = getPublicPrice(prod.precioUSD);
    const priceBs = calcPriceBs(baseUSD);
    const isOutOfStock = Number(prod.stockActual || 0) <= 0;

    const setEl = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setEl('plb-header-title', '🔍 Detalle del Producto');
    setEl('plb-category', prod.categoria || 'Insumo');
    setEl('plb-sku', prod.sku ? `SKU: ${prod.sku}` : '');
    setEl('plb-title', prod.nombre || '');
    setEl('plb-desc', prod.descripcion || 'Insumo profesional seleccionado por Tiendas Yolo®.');
    setEl('plb-price-bs', formatBsVE(priceBs));
    setEl('plb-price-usd', formatRefUsd(baseUSD));
    setEl('plb-qty-val', String(lightboxState.qty));

    // Render miniaturas
    const thumbsEl = document.getElementById('plb-thumbs-strip');
    if (thumbsEl) {
      if (photos.length > 1) {
        thumbsEl.style.display = 'flex';
        thumbsEl.innerHTML = photos.map((ph, idx) => `
          <button type="button" class="plb-thumb-btn ${idx === startIdx ? 'active' : ''}" data-plb-idx="${idx}" title="${escapeHtmlInline(ph.label || '')}">
            <img src="${sanitizeUrlAttr(ph.resolved)}" alt="${escapeHtmlInline(ph.label || 'Foto')}" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='logo-yolo.png'">
            ${ph.hex ? `<span class="plb-thumb-dot" style="background:${sanitizeCssColor(ph.hex)};"></span>` : ''}
          </button>
        `).join('');
        thumbsEl.querySelectorAll('.plb-thumb-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            lightboxState.currentIdx = Number(btn.dataset.plbIdx || 0);
            updateLightboxPhotoView();
          });
        });
      } else {
        thumbsEl.style.display = 'none';
        thumbsEl.innerHTML = '';
      }
    }

    // Render tonos
    const swWrap = document.getElementById('plb-swatches-wrap');
    const swDots = document.getElementById('plb-swatches-dots');
    const swLbl = document.getElementById('plb-selected-tone');
    if (swWrap && swDots) {
      if (Array.isArray(prod.colores) && prod.colores.length > 0) {
        swWrap.style.display = 'block';
        const activeCol = (selectedToneIdx >= 0 && prod.colores[selectedToneIdx]) ? prod.colores[selectedToneIdx] : null;
        if (swLbl) {
          swLbl.textContent = activeCol
            ? activeCol.nombre
            : `${prod.colores.length} ${prod.colores.length === 1 ? 'disponible' : 'disponibles'} (toca uno)`;
        }
        swDots.innerHTML = prod.colores.map((c, idx) => `
          <button type="button" class="swatch-dot ${isLightHexColor(c.hex) ? 'is-light-color' : ''} ${idx === selectedToneIdx ? 'active' : ''}"
                  style="background-color:${sanitizeCssColor(c.hex)};"
                  title="${escapeHtmlInline(c.nombre || '')}"
                  data-tone-idx="${idx}"></button>
        `).join('');
        swDots.querySelectorAll('.swatch-dot').forEach(dot => {
          dot.addEventListener('click', () => {
            const tIdx = Number(dot.dataset.toneIdx || 0);
            window.YoloApp.selectProductColor(prod.id, tIdx);
            if (swLbl && prod.colores[tIdx]) swLbl.textContent = prod.colores[tIdx].nombre;
            swDots.querySelectorAll('.swatch-dot').forEach((d, i) => d.classList.toggle('active', i === tIdx));
            const targetUrl = prod.colores[tIdx] && prod.colores[tIdx].imagenURL ? resolveImgPath(prod.colores[tIdx].imagenURL) : '';
            const matchPhotoIdx = lightboxState.photos.findIndex(ph => ph.toneIdx === tIdx || (targetUrl && ph.resolved === targetUrl));
            if (matchPhotoIdx >= 0) {
              lightboxState.currentIdx = matchPhotoIdx;
              updateLightboxPhotoView();
            }
          });
        });
      } else {
        swWrap.style.display = 'none';
      }
    }

    // Estado visual "Agotado" sobre la foto ampliada y acciones
    const plbStage = document.getElementById('plb-stage');
    const plbSoldOutOverlay = document.getElementById('plb-sold-out-overlay');
    const plbQtyStepper = document.getElementById('plb-qty-stepper');
    if (plbStage) plbStage.classList.toggle('is-sold-out', isOutOfStock);
    if (plbSoldOutOverlay) plbSoldOutOverlay.style.display = isOutOfStock ? 'flex' : 'none';
    if (plbQtyStepper) plbQtyStepper.style.display = isOutOfStock ? 'none' : 'inline-flex';

    // Botón agregar al carrito
    const addBtn = document.getElementById('plb-add-cart-btn');
    const minusBtn = document.getElementById('plb-qty-minus');
    const plusBtn = document.getElementById('plb-qty-plus');
    if (addBtn) {
      addBtn.classList.toggle('btn-sold-out-pill', isOutOfStock);
      addBtn.style.opacity = '';
      if (isOutOfStock) {
        addBtn.disabled = true;
        addBtn.setAttribute('aria-disabled', 'true');
        addBtn.innerHTML = '<span>Temporalmente Agotado</span>';
      } else {
        addBtn.disabled = false;
        addBtn.removeAttribute('aria-disabled');
        addBtn.innerHTML = '<span>🛒 Agregar al Carrito</span>';
      }
    }
    if (minusBtn) minusBtn.disabled = isOutOfStock;
    if (plusBtn) plusBtn.disabled = isOutOfStock;

    updateLightboxPhotoView();
    modal.style.display = 'flex';
  }

  function initProductLightboxControls() {
    const modal = document.getElementById('modal-product-lightbox');
    const stage = document.getElementById('plb-stage');
    const mainImg = document.getElementById('plb-main-img');
    const zoomBtn = document.getElementById('plb-zoom-btn');
    const prevBtn = document.getElementById('plb-prev-btn');
    const nextBtn = document.getElementById('plb-next-btn');
    const minusBtn = document.getElementById('plb-qty-minus');
    const plusBtn = document.getElementById('plb-qty-plus');
    const addBtn = document.getElementById('plb-add-cart-btn');
    const shareBtn = document.getElementById('plb-share-btn');

    if (shareBtn) {
      shareBtn.addEventListener('click', async () => {
        if (!lightboxState.prodId) return;
        const prod = state.products.find(p => p.id === lightboxState.prodId);
        if (!prod) return;
        const baseUSD = getPublicPrice(prod.precioUSD);
        const priceBs = calcPriceBs(baseUSD);
        const storeUrl = new URL('./', window.location.href).href;
        const shareText = `✨ *${prod.nombre}* — ${formatBsVE(priceBs)} (${formatRefUsd(baseUSD)}) en Tiendas Yolo® 🌸\nMira el catálogo aquí: ${storeUrl}`;
        if (navigator.share) {
          try {
            await navigator.share({ title: `${prod.nombre} | Tiendas Yolo®`, text: shareText, url: storeUrl });
            return;
          } catch (e) {
            if (e && e.name === 'AbortError') return;
          }
        }
        try {
          await navigator.clipboard.writeText(shareText);
          showToast('📋 Enlace del producto copiado para compartir.', 'success');
        } catch (e) {
          window.open(`https://wa.me/?text=${encodeURIComponent(shareText)}`, '_blank', 'noopener');
        }
      });
    }

    const toggleZoom = () => {
      if (!stage) return;
      lightboxState.zoomed = !lightboxState.zoomed;
      stage.classList.toggle('is-zoomed', lightboxState.zoomed);
      if (zoomBtn) zoomBtn.textContent = lightboxState.zoomed ? '🔎 Alejar' : '🔍 Zoom';
      if (!lightboxState.zoomed) {
        stage.scrollTop = 0;
        stage.scrollLeft = 0;
      }
    };

    if (mainImg) mainImg.addEventListener('click', toggleZoom);
    if (zoomBtn) zoomBtn.addEventListener('click', (e) => { e.stopPropagation(); toggleZoom(); });
    if (prevBtn) prevBtn.addEventListener('click', (e) => { e.stopPropagation(); lightboxState.currentIdx -= 1; updateLightboxPhotoView(); });
    if (nextBtn) nextBtn.addEventListener('click', (e) => { e.stopPropagation(); lightboxState.currentIdx += 1; updateLightboxPhotoView(); });

    if (stage) {
      stage.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length === 1) lightboxState.touchStartX = e.touches[0].clientX;
      }, { passive: true });
      stage.addEventListener('touchend', (e) => {
        if (lightboxState.zoomed || lightboxState.photos.length <= 1) return;
        const endX = e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientX : 0;
        const delta = endX - lightboxState.touchStartX;
        if (Math.abs(delta) > 45) {
          lightboxState.currentIdx += (delta < 0 ? 1 : -1);
          updateLightboxPhotoView();
        }
      }, { passive: true });
    }

    if (minusBtn) {
      minusBtn.addEventListener('click', () => {
        lightboxState.qty = Math.max(1, lightboxState.qty - 1);
        const el = document.getElementById('plb-qty-val');
        if (el) el.textContent = String(lightboxState.qty);
        if (lightboxState.prodId) state.cardQuantities[lightboxState.prodId] = lightboxState.qty;
      });
    }
    if (plusBtn) {
      plusBtn.addEventListener('click', () => {
        lightboxState.qty += 1;
        const el = document.getElementById('plb-qty-val');
        if (el) el.textContent = String(lightboxState.qty);
        if (lightboxState.prodId) state.cardQuantities[lightboxState.prodId] = lightboxState.qty;
      });
    }
    if (addBtn) {
      addBtn.addEventListener('click', () => {
        if (!lightboxState.prodId) return;
        state.cardQuantities[lightboxState.prodId] = lightboxState.qty;
        addToCart(lightboxState.prodId);
        if (modal) modal.style.display = 'none';
      });
    }

    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) modal.style.display = 'none';
      });
    }

    window.addEventListener('keydown', (e) => {
      if (!modal || modal.style.display === 'none') return;
      if (e.key === 'Escape') modal.style.display = 'none';
      else if (e.key === 'ArrowLeft' && lightboxState.photos.length > 1) {
        lightboxState.currentIdx -= 1;
        updateLightboxPhotoView();
      } else if (e.key === 'ArrowRight' && lightboxState.photos.length > 1) {
        lightboxState.currentIdx += 1;
        updateLightboxPhotoView();
      }
    });
  }

  // ============================================================================
  // GESTIÓN DEL CARRITO DE COMPRAS
  // ============================================================================
  function adjustCardQty(prodId, delta) {
    const current = state.cardQuantities[prodId] || 1;
    const next = Math.max(1, current + delta);
    state.cardQuantities[prodId] = next;
    const el = document.getElementById(`stepper-val-${prodId}`);
    if (el) el.textContent = next;
  }

  function addToCart(prodId) {
    const prod = state.products.find(p => p.id === prodId);
    if (!prod) return;

    const available = Number(prod.stockActual || 0);
    if (available <= 0) {
      showToast(`⚠️ Este insumo se encuentra actualmente agotado en inventario.`, "warning");
      return;
    }

    const selectedColorIdx = getEffectiveSelectedToneIdx(prod);
    const selectedColor = (selectedColorIdx >= 0 && prod.colores && prod.colores[selectedColorIdx]) ? prod.colores[selectedColorIdx] : null;
    const itemImg = (selectedColor && selectedColor.imagenURL) || getDefaultProductCoverUrl(prod);
    const itemName = selectedColor ? `${prod.nombre} (${selectedColor.nombre})` : prod.nombre;

    const qtyToAdd = state.cardQuantities[prodId] || 1;
    const existing = state.cart.find(item => item.id === prodId && item.nombre === itemName);
    const inCart = state.cart
      .filter(item => item.id === prodId)
      .reduce((sum, item) => sum + Number(item.quantity || 0), 0);

    if (inCart + qtyToAdd > available) {
      const remaining = available - inCart;
      if (remaining <= 0) {
        showToast(`⚠️ Ya tienes en tu pedido todo el stock disponible (${available} unidades).`, "warning");
        return;
      }

      if (existing) {
        existing.quantity += remaining;
      } else {
        state.cart.push({
          id: prod.id,
          nombre: itemName,
          categoria: prod.categoria,
          precioUSD: getPublicBcvPrice(prod.precioUSD),
          precioBaseUSD: Number(prod.precioUSD || 0),
          imagenURL: itemImg,
          quantity: remaining
        });
      }
      showToast(`⚠️ Solo disponemos de ${available} unidades en inventario. Se ajustaron ${remaining} a tu pedido.`, "info");
    } else {
      if (existing) {
        existing.quantity += qtyToAdd;
      } else {
        state.cart.push({
          id: prod.id,
          nombre: itemName,
          categoria: prod.categoria,
          precioUSD: getPublicBcvPrice(prod.precioUSD),
          precioBaseUSD: Number(prod.precioUSD || 0),
          imagenURL: itemImg,
          quantity: qtyToAdd
        });
      }
      showToast(`🌸 ¡${qtyToAdd}x ${itemName.substring(0, 24)}... agregado!`, "success");
    }

    state.cardQuantities[prodId] = 1;
    const el = document.getElementById(`stepper-val-${prodId}`);
    if (el) el.textContent = 1;

    saveData();
    updateCartUI();
  }

  function updateCartUI() {
    const counter = document.getElementById('cart-counter');
    const mCounter = document.getElementById('m-cart-badge');
    const headerTotal = document.getElementById('cart-total-header');
    const list = document.getElementById('cart-items-list');

    const totalQty = state.cart.reduce((sum, item) => sum + item.quantity, 0);
    const subtotalUSD = state.cart.reduce((sum, item) => sum + (item.precioUSD * item.quantity), 0);
    const subtotalBs = calcPriceBs(subtotalUSD);

    const delTypeSelect = document.getElementById('cart-delivery-type');
    const delType = delTypeSelect ? delTypeSelect.value : 'delivery-maracaibo';

    // Descuento automático Club de Clientes VIP
    const vipActive = state.config.vipClubActive !== false;
    const vipMinOrders = Number(state.config.vipMinOrders || 5);
    const vipDiscountPct = Number(state.config.vipDiscountPercent || 10);
    const clientOrders = (state.clientProfile && state.clientProfile.ordersCount) || 0;
    const isVIP = vipActive && clientOrders >= vipMinOrders;

    let vipDiscountUSD = 0;
    if (isVIP && subtotalUSD > 0) {
      vipDiscountUSD = Math.round(subtotalUSD * (vipDiscountPct / 100) * 100) / 100;
    }

    // Descuento por pago en divisas desactivado
    const cashDiscountPct = 0;
    const isCashBenefit = false;
    const cashDiscountUSD = 0;

    let deliveryUSD = 0;
    if (subtotalUSD > 0) {
      if (delType === 'retiro-personal' || delType === 'envio-nacional') {
        deliveryUSD = 0;
      } else {
        deliveryUSD = getDeliveryFeeByKm(state.deliveryDistanceKm);
      }
    }

    const totalUSD = Math.max(0, subtotalUSD - vipDiscountUSD - cashDiscountUSD) + deliveryUSD;
    const totalBs = calcPriceBs(totalUSD);
    const vipDiscountBs = calcPriceBs(vipDiscountUSD);
    const deliveryBs = calcPriceBs(deliveryUSD);

    if (counter) counter.textContent = totalQty;
    if (mCounter) mCounter.textContent = totalQty;
    if (headerTotal) headerTotal.textContent = formatBsVE(subtotalBs);

    // Actualizar totales en el drawer
    const sSub = document.getElementById('cart-summary-subtotal');
    const sVipRow = document.getElementById('cart-vip-discount-row');
    const sVipPct = document.getElementById('cart-vip-pct-label');
    const sVipDisc = document.getElementById('cart-summary-vip-discount');
    const sCashRow = document.getElementById('cart-cash-discount-row');
    const sCashPct = document.getElementById('cart-cash-pct-label');
    const sCashDisc = document.getElementById('cart-summary-cash-discount');
    const sDel = document.getElementById('cart-summary-delivery');
    const sTotUSD = document.getElementById('cart-summary-total-usd');
    const sTotBs = document.getElementById('cart-summary-total-bs');

    if (sSub) sSub.textContent = `${formatBsVE(subtotalBs)} (${formatRefUsd(subtotalUSD)})`;

    if (sVipRow && sVipDisc) {
      if (isVIP && vipDiscountUSD > 0) {
        sVipRow.style.display = 'flex';
        if (sVipPct) sVipPct.textContent = `${vipDiscountPct}%`;
        sVipDisc.textContent = `-${formatBsVE(vipDiscountBs)} (-$${vipDiscountUSD.toFixed(2)})`;
      } else {
        sVipRow.style.display = 'none';
      }
    }

    if (sCashRow && sCashDisc) {
      if (isCashBenefit && cashDiscountUSD > 0) {
        sCashRow.style.display = 'flex';
        if (sCashPct) sCashPct.textContent = `${cashDiscountPct}%`;
        sCashDisc.textContent = `-$${cashDiscountUSD.toFixed(2)}`;
      } else {
        sCashRow.style.display = 'none';
      }
    }

    if (sDel) {
      if (delType === 'retiro-personal') {
        sDel.textContent = "Retiro Personal (Sin Costo)";
        sDel.className = "free-delivery font-bold";
      } else if (delType === 'envio-nacional') {
        sDel.textContent = "Cobro a Destino (MRW / Tealca / Zoom)";
        sDel.className = "font-bold";
      } else {
        sDel.textContent = `${formatBsVE(deliveryBs)} (${formatRefUsd(deliveryUSD)})${state.deliveryDistanceKm ? ` · ${state.deliveryDistanceKm} km` : ''}`;
        sDel.className = "font-bold";
      }
    }
    if (sTotBs) sTotBs.textContent = formatBsVE(totalBs);
    if (sTotUSD) sTotUSD.textContent = formatRefUsd(totalUSD);

    // Renderizar lista en el drawer
    if (list) {
      if (state.cart.length === 0) {
        list.innerHTML = `
          <div style="text-align:center; padding:30px 10px; color:var(--text-muted);">
            <span style="font-size:2.5rem;">🛍️</span>
            <p style="margin-top:8px; font-weight:600;">Tu pedido está vacío</p>
            <p style="font-size:0.8rem;">Selecciona insumos del catálogo para comenzar.</p>
          </div>
        `;
      } else {
        list.innerHTML = state.cart.map((item, idx) => {
          const itemUnitBs = calcPriceBs(item.precioUSD);
          const itemTotalUSD = item.precioUSD * item.quantity;
          const itemTotalBs = calcPriceBs(itemTotalUSD);
          const imgSrc = resolveImgPath(item.imagenURL || 'logo-yolo.png');
          const safeItemName = escapeHtmlInline(item.nombre);
          const safeImg = sanitizeUrlAttr(imgSrc);
          return `
            <div class="cart-item-row">
              <img src="${safeImg}" alt="${safeItemName}" class="cart-item-thumb" onerror="this.onerror=null; this.src='assets/logo-yolo.png'">
              <div class="cart-item-info">
                <strong class="cart-item-name">${safeItemName}</strong>
                <span class="cart-item-price">${formatBsVE(itemUnitBs)} c/u · ${formatRefUsd(item.precioUSD)}</span>
                <span class="cart-item-subtotal">Total: ${formatBsVE(itemTotalBs)} (${formatRefUsd(itemTotalUSD)})</span>
              </div>
              <div class="cart-item-actions">
                <div class="card-qty-stepper compact">
                  <button type="button" class="btn-stepper" onclick="window.YoloApp.updateCartItemQty(${idx}, -1)">-</button>
                  <span class="stepper-val">${item.quantity}</span>
                  <button type="button" class="btn-stepper" onclick="window.YoloApp.updateCartItemQty(${idx}, 1)">+</button>
                </div>
                <button type="button" class="btn-remove-item" onclick="window.YoloApp.removeCartItem(${idx})" title="Eliminar">🗑️</button>
              </div>
            </div>
          `;
        }).join('');
      }
    }
  }

  function updateCartItemQty(index, delta) {
    if (!state.cart[index]) return;
    state.cart[index].quantity += delta;
    if (state.cart[index].quantity <= 0) {
      state.cart.splice(index, 1);
    }
    saveData();
    updateCartUI();
  }

  function removeCartItem(index) {
    if (!state.cart[index]) return;
    state.cart.splice(index, 1);
    saveData();
    updateCartUI();
  }

  function clearCart() {
    if (state.cart.length === 0) return;
    if (confirm("¿Deseas vaciar todos los insumos de tu pedido?")) {
      state.cart = [];
      saveData();
      updateCartUI();
    }
  }

  // ============================================================================
  // MÓDULO DE PAGO Y AUTENTICACIÓN BANCARIA EN LA APP
  // ============================================================================
  function openPaymentModalFromCart() {
    if (state.cart.length === 0) {
      alert("Tu carrito está vacío. Agrega insumos antes de pagar.");
      return;
    }

    // Verificación estricta de stock disponible para evitar sobreventa concurrente
    loadData();
    for (const item of state.cart) {
      const prod = state.products.find(p => p.id === item.id);
      const available = prod ? Number(prod.stockActual || 0) : 0;
      if (!prod || available < item.quantity) {
        alert(`⚠️ El insumo "${item.nombre}" se ha agotado o supera el stock disponible (${available} unidades en inventario). Por favor ajusta tu carrito.`);
        showToast(`⚠️ Stock insuficiente para "${item.nombre}" (${available} disponibles)`, "error");
        updateCartUI();
        return;
      }
    }

    const clientName = document.getElementById('cart-client-name').value.trim();
    const clientPhone = document.getElementById('cart-client-phone').value.trim();
    const clientAddress = document.getElementById('cart-delivery-address').value.trim();

    if (!clientName || !clientPhone) {
      alert("Por favor completa tu Nombre y Teléfono WhatsApp en los datos de entrega.");
      return;
    }

    const subtotalUSD = state.cart.reduce((sum, item) => sum + (item.precioUSD * item.quantity), 0);
    const delType = document.getElementById('cart-delivery-type').value;
    
    // Descuento VIP si aplica
    const vipActive = state.config.vipClubActive !== false;
    const vipMinOrders = Number(state.config.vipMinOrders || 5);
    const vipDiscountPct = Number(state.config.vipDiscountPercent || 10);
    const clientOrders = (state.clientProfile && state.clientProfile.ordersCount) || 0;
    const isVIP = vipActive && clientOrders >= vipMinOrders;

    let vipDiscountUSD = 0;
    if (isVIP && subtotalUSD > 0) {
      vipDiscountUSD = Math.round(subtotalUSD * (vipDiscountPct / 100) * 100) / 100;
    }

    let deliveryUSD = 0;
    if (subtotalUSD > 0) {
      if (delType === 'retiro-personal' || delType === 'envio-nacional') {
        deliveryUSD = 0;
      } else {
        deliveryUSD = getDeliveryFeeByKm(state.deliveryDistanceKm);
      }
    }

    // Método de pago planeado y descuento por divisas
    const payMethodCart = document.getElementById('cart-payment-method') ? document.getElementById('cart-payment-method').value : 'Pago Móvil';
    const payInputMethod = document.getElementById('pay-input-method');
    if (payInputMethod) payInputMethod.value = payMethodCart;

    const cashDiscountPct = 0;
    const isCashBenefit = false;
    const cashDiscountUSD = 0;

    const totalUSD = Math.max(0, subtotalUSD - vipDiscountUSD - cashDiscountUSD) + deliveryUSD;
    const rate = getStoreRate();
    const totalBs = calcPriceBs(totalUSD);
    const coordsVal = document.getElementById('cart-delivery-coords') ? document.getElementById('cart-delivery-coords').value.trim() : '';

    state.currentPaymentOrder = {
      clientName: clientName,
      clientPhone: clientPhone,
      clientSalon: document.getElementById('cart-client-salon').value.trim() || 'Particular',
      clientAddress: clientAddress || 'Maracaibo',
      deliveryType: delType,
      deliveryKm: state.deliveryDistanceKm,
      deliveryCoords: coordsVal,
      notes: document.getElementById('cart-notes').value.trim(),
      items: JSON.parse(JSON.stringify(state.cart)),
      subtotalUSD: subtotalUSD,
      isVIP: isVIP,
      vipDiscountPercent: isVIP ? vipDiscountPct : 0,
      vipDiscountUSD: vipDiscountUSD,
      cashDiscountPercent: isCashBenefit ? cashDiscountPct : 0,
      cashDiscountUSD: cashDiscountUSD,
      deliveryUSD: deliveryUSD,
      totalUSD: totalUSD,
      rateStore: rate,
      rateBCV: rate,
      totalBs: totalBs,
      paymentMethod: payMethodCart
    };

    // Actualizar modal de pagos con totales dinámicos (Bolívares primero + Ref. USD)
    document.getElementById('pay-modal-bs').textContent = formatBsVE(totalBs);
    document.getElementById('pay-modal-usd').textContent = formatRefUsd(totalUSD);
    const copyPmBs = document.getElementById('copy-pm-bs');
    if (copyPmBs) copyPmBs.textContent = formatBsVE(totalBs);

    const rateNoteEl = document.getElementById('pay-modal-rate-note');
    if (rateNoteEl) {
      rateNoteEl.textContent = 'Pago Móvil / Transferencia en Bs.';
      rateNoteEl.style.color = '';
    }

    // Cargar cuentas bancarias sincronizadas en la nube por el administrador (v38.3)
    applyPaymentSettingsToDOM();

    // Cerrar carrito y abrir modal de pago
    document.getElementById('cart-drawer-modal').style.display = 'none';
    document.getElementById('modal-payment-auth').style.display = 'flex';
  }

  // Sincronización en tiempo real al cambiar método en el modal de pago
  function syncPaymentModalWithMethod() {
    if (!state.currentPaymentOrder) return;
    const method = document.getElementById('pay-input-method') ? document.getElementById('pay-input-method').value : 'Pago Móvil';
    const subtotal = state.currentPaymentOrder.subtotalUSD || 0;
    const vipDisc = state.currentPaymentOrder.vipDiscountUSD || 0;
    const del = state.currentPaymentOrder.deliveryUSD || 0;
    const totalUSD = Math.max(0, subtotal - vipDisc) + del;
    const totalBs = calcPriceBs(totalUSD);

    state.currentPaymentOrder.totalUSD = totalUSD;
    state.currentPaymentOrder.totalBs = totalBs;
    state.currentPaymentOrder.cashDiscountUSD = 0;
    state.currentPaymentOrder.cashDiscountPercent = 0;
    state.currentPaymentOrder.paymentMethod = method;

    const usdEl = document.getElementById('pay-modal-usd');
    const bsEl = document.getElementById('pay-modal-bs');
    const noteEl = document.getElementById('pay-modal-rate-note');
    const copyPmBs = document.getElementById('copy-pm-bs');
    if (bsEl) bsEl.textContent = formatBsVE(totalBs);
    if (usdEl) usdEl.textContent = formatRefUsd(totalUSD);
    if (copyPmBs) copyPmBs.textContent = formatBsVE(totalBs);
    if (noteEl) {
      noteEl.textContent = 'Pago Móvil / Transferencia en Bs.';
      noteEl.style.color = '';
    }
  }

  async function handlePaymentAuthSubmit(e) {
    e.preventDefault();
    if (handlePaymentAuthSubmit._submitting) return;
    if (!state.currentPaymentOrder) {
      alert("No hay una orden activa.");
      return;
    }

    // Doble verificación al momento exacto de procesar el pago para evitar sobreventa
    loadData();
    for (const item of (state.currentPaymentOrder.items || [])) {
      const prod = state.products.find(p => p.id === item.id);
      const available = prod ? Number(prod.stockActual || 0) : 0;
      if (!prod || available < item.quantity) {
        alert(`⚠️ Lo sentimos, el insumo "${item.nombre}" fue adquirido hace un momento y solo quedan ${available} unidades disponibles. Por favor ajusta tu pedido.`);
        showToast(`⚠️ Stock agotado o insuficiente para "${item.nombre}"`, "error");
        document.getElementById('modal-payment-auth').style.display = 'none';
        document.getElementById('cart-drawer-modal').style.display = 'flex';
        updateCartUI();
        return;
      }
    }

    const method = document.getElementById('pay-input-method').value;
    const bank = document.getElementById('pay-input-bank').value.trim();
    const ref = document.getElementById('pay-input-ref').value.trim();
    const holder = document.getElementById('pay-input-holder').value.trim();

    // Validación algorítmica de referencia bancaria o hash
    if (method !== 'Efectivo $' && (!ref || ref.length < 4 || /^(0+|1234+|9999+)$/.test(ref))) {
      alert("❌ Por favor ingresa un número de referencia válido (mínimo 4 dígitos del comprobante o Pay ID).");
      return;
    }

    const submitBtn = document.getElementById('btn-submit-verify-payment');
    const prevBtnText = submitBtn ? submitBtn.textContent : '';
    handlePaymentAuthSubmit._submitting = true;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = '⏳ Subiendo comprobante y registrando...';
    }

    try {
      // Generar código de autenticación y nota de entrega
      const authCode = `AUTH-YOLO-${Math.floor(100000 + Math.random() * 900000)}`;
      const orderId = `NE-2026-${String(Date.now()).slice(-4)}`;
      const nowStr = new Date().toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' });

      const cleanOrderClientName = stripSheetApostrophe(state.currentPaymentOrder.clientName || 'Cliente');
      const cleanOrderClientPhone = cleanPhoneDisplay(state.currentPaymentOrder.clientPhone || '');
      const cleanOrderClientSalon = stripSheetApostrophe(state.currentPaymentOrder.clientSalon || '');
      const cleanOrderClientAddress = stripSheetApostrophe(state.currentPaymentOrder.clientAddress || 'Maracaibo');

      // Subir comprobante bancario a Google Drive antes de registrar en Sheets
      const rawVoucherBase64 = state.tempPaymentVoucher || null;
      let uploadedVoucherUrl = '';
      let finalVoucherImg = rawVoucherBase64;
      if (rawVoucherBase64 && String(rawVoucherBase64).startsWith('data:image/')) {
        try {
          const uploadRes = await callCloudApi('upload_photo', {
            base64: rawVoucherBase64,
            fileName: `comprobante_${orderId}.jpg`,
            subfolder: 'comprobantes',
            orderId: orderId,
            phone: cleanOrderClientPhone
          }, 'POST');
          if (uploadRes && uploadRes.success && uploadRes.data && uploadRes.data.url) {
            uploadedVoucherUrl = String(uploadRes.data.url).trim();
            finalVoucherImg = uploadedVoucherUrl;
          } else {
            showToast('⚠️ Pedido registrado; no se pudo subir el comprobante a la nube ahora. Envía la captura por WhatsApp.', 'info');
          }
        } catch (upErr) {
          console.warn('Error subiendo comprobante a Drive:', upErr);
          showToast('⚠️ Pedido registrado; sin conexión para subir la captura. Puedes enviarla por WhatsApp.', 'info');
        }
      }

      // Enlace de navegación GPS directo para el conductor del vehículo
      let deliveryNavUrl = null;
      const destCoords = state.currentPaymentOrder.deliveryCoords;
      if (destCoords) {
        const parsed = parseCoordinatesString(destCoords);
        if (parsed) {
          deliveryNavUrl = `https://www.google.com/maps/dir/?api=1&destination=${parsed.lat},${parsed.lng}`;
        } else {
          deliveryNavUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destCoords)}`;
        }
      }

      let delTypeLabel = state.currentPaymentOrder.deliveryType;
      if (delTypeLabel === 'delivery-maracaibo') delTypeLabel = 'Delivery en Vehículo';
      else if (delTypeLabel === 'retiro-personal') delTypeLabel = 'Retiro en Tienda';
      else if (delTypeLabel === 'envio-nacional') delTypeLabel = 'Envío Nacional';

      const completedOrder = Object.assign({}, state.currentPaymentOrder, {
        id: orderId,
        clientName: cleanOrderClientName,
        clientPhone: cleanOrderClientPhone,
        clientSalon: cleanOrderClientSalon,
        clientAddress: cleanOrderClientAddress,
        cliente: cleanOrderClientName,
        telefono: cleanOrderClientPhone,
        salon: cleanOrderClientSalon,
        direccion: cleanOrderClientAddress,
        tipoEntrega: delTypeLabel,
        fecha: nowStr,
        authCode: authCode,
        date: nowStr,
        paymentMethod: method,
        paymentBank: bank,
        paymentRef: ref,
        paymentHolder: holder,
        referenciaPago: ref,
        bancoOrigen: bank,
        metodoPago: method,
        comprobanteURL: uploadedVoucherUrl,
        voucherImg: finalVoucherImg || null,
        deliveryNavUrl: deliveryNavUrl,
        status: 'PENDIENTE_VERIFICACION',
        estado: 'Pendiente de verificación'
      });

      state.orders.unshift(completedOrder);

      // Limpiar comprobante temporal y campo de subida
      state.tempPaymentVoucher = null;
      const vInput = document.getElementById('pay-input-voucher');
      if (vInput) vInput.value = '';
      const vName = document.getElementById('pay-voucher-filename');
      if (vName) vName.textContent = 'Sin archivo seleccionado';
      const vPrev = document.getElementById('pay-voucher-preview-box');
      if (vPrev) vPrev.style.display = 'none';

      // Si tiene perfil de cliente, registrar en su historial y guardar de forma duradera
      if (state.clientProfile) {
        state.clientProfile.ordersCount = (state.clientProfile.ordersCount || 0) + 1;
        saveClientSessionDurable(state.clientProfile, state.clientProfile.keepSignedIn !== false);
      }

      // Registrar o actualizar cliente localmente (en la nube lo realiza save_order en servidor de forma segura)
      saveClientToCrm({
        name: completedOrder.cliente,
        phone: completedOrder.telefono,
        salon: completedOrder.salon,
        address: completedOrder.direccion,
        instagram: (state.clientProfile && state.clientProfile.instagram) || '',
        level: formatClientLevelLabel((state.clientProfile && state.clientProfile.level) || '🌟 Cliente Yolo'),
        ordersCount: (state.clientProfile && state.clientProfile.ordersCount) || 1,
        orderTotalUSD: Number(completedOrder.totalUSD || 0)
      }, true);

      // Descontar inventario de insumos vendidos
      if (completedOrder.items && Array.isArray(completedOrder.items)) {
        completedOrder.items.forEach(it => {
          const p = state.products.find(prod => prod.id === it.id);
          if (p) {
            p.stockActual = Math.max(0, (p.stockActual || 0) - it.quantity);
          }
        });
        renderProducts();
      }

      state.cart = [];
      saveData();
      updateCartUI();

      // Sincronizar con Google Sheets permanente (incluye comprobanteURL en Drive)
      syncOrderToSheets(completedOrder);

      // Cerrar modal de pago y abrir Nota de Entrega boutique
      document.getElementById('modal-payment-auth').style.display = 'none';
      renderDeliveryNote(completedOrder);
      showToast("✅ ¡Pago autenticado y registrado con éxito!", "success");
    } finally {
      handlePaymentAuthSubmit._submitting = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevBtnText || '🛡️ Autenticar Pago & Generar Nota de Entrega';
      }
    }
  }

  // ============================================================================
  // MINI NOTA DE ENTREGA DIGITAL (TICKET CLIENTE BOUTIQUE GLAMOUR)
  // ============================================================================
  function renderDeliveryNote(order) {
    if (!order) return;
    const rate = Number(order.rateStore || order.rateBCV || getStoreRate());
    const totalBs = Number(order.totalBs || (Number(order.totalUSD || 0) * rate));
    const toOrderBs = (usd) => Math.round(Number(usd || 0) * rate * 100) / 100;

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    setTxt('ticket-id', order.id || '#NE-2026-0001');
    setTxt('ticket-date', order.date || new Date().toLocaleString('es-VE'));
    setTxt('ticket-auth-code', order.authCode || 'AUTH-YOLO-000000');
    
    let delTypeDesc = order.deliveryType || 'Delivery Maracaibo';
    if (delTypeDesc === 'delivery-maracaibo' || delTypeDesc === 'Delivery en Vehículo') delTypeDesc = '🚗 Delivery en Vehículo Particular (Maracaibo)';
    if (delTypeDesc === 'retiro-personal' || delTypeDesc === 'Retiro en Tienda') delTypeDesc = '🛍️ Retiro en Tienda Física';
    if (delTypeDesc === 'envio-nacional' || delTypeDesc === 'Envío Nacional') delTypeDesc = '📦 Envío Nacional (MRW/Tealca/Zoom)';
    setTxt('ticket-delivery-type', delTypeDesc);

    const safeClientName = stripSheetApostrophe(order.clientName || order.cliente || 'Cliente') || 'Cliente';
    const safeClientPhone = cleanPhoneDisplay(order.clientPhone || order.telefono || '') || '-';
    const safeClientSalon = stripSheetApostrophe(order.clientSalon || order.salon || 'Particular') || 'Particular';
    setTxt('ticket-client-name', safeClientName);
    setTxt('ticket-client-phone', safeClientPhone);
    setTxt('ticket-client-salon', safeClientSalon);

    let addrText = stripSheetApostrophe(order.clientAddress || order.direccion || 'Maracaibo, Zulia') || 'Maracaibo, Zulia';
    if (order.deliveryKm) {
      addrText += ` • [GPS: ${order.deliveryKm} km desde Tiendas Yolo]`;
    }
    setTxt('ticket-client-address', addrText);

    // Tabla de items (Bolívares primero + Ref. USD)
    const tbody = document.getElementById('ticket-items-tbody');
    if (tbody) {
      tbody.innerHTML = (order.items || []).map(item => {
        const unitUsd = Number(item.precioUSD || 0);
        const itemTotUsd = unitUsd * item.quantity;
        const unitBs = toOrderBs(unitUsd);
        const itemTotBs = toOrderBs(itemTotUsd);
        return `
          <tr>
            <td>${Number(item.quantity || 1)}</td>
            <td><strong>${escapeHtmlInline(item.nombre)}</strong></td>
            <td>${formatBsVE(unitBs)}<div style="font-size:0.72em; opacity:0.75;">${formatRefUsd(unitUsd)}</div></td>
            <td><strong>${formatBsVE(itemTotBs)}</strong><div style="font-size:0.72em; opacity:0.75;">${formatRefUsd(itemTotUsd)}</div></td>
          </tr>
        `;
      }).join('');
    }

    const subtotalUsdVal = Number(order.subtotalUSD || 0);
    setTxt('ticket-subtotal-usd', `${formatBsVE(toOrderBs(subtotalUsdVal))} (${formatRefUsd(subtotalUsdVal)})`);

    // Descuento VIP si aplica
    const discountRow = document.getElementById('ticket-discount-row');
    const totalDiscountUSD = (Number(order.vipDiscountUSD) || 0) + (Number(order.cashDiscountUSD) || 0);
    if (discountRow) {
      if (totalDiscountUSD > 0) {
        discountRow.style.display = 'flex';
        const lblEl = document.getElementById('ticket-discount-label');
        if (lblEl) lblEl.textContent = 'Descuento Club VIP:';
        const valEl = document.getElementById('ticket-discount-usd');
        if (valEl) valEl.textContent = `-${formatBsVE(toOrderBs(totalDiscountUSD))} (-$${totalDiscountUSD.toFixed(2)})`;
      } else {
        discountRow.style.display = 'none';
      }
    }

    const delEl = document.getElementById('ticket-delivery-usd');
    if (delEl) {
      if (order.deliveryType === 'retiro-personal') {
        delEl.textContent = "Retiro Personal (Sin Costo)";
        delEl.className = "font-bold";
      } else if (order.deliveryType === 'envio-nacional') {
        delEl.textContent = "Cobro a Destino (Nacional)";
        delEl.className = "font-bold";
      } else {
        const delUsdVal = Number(order.deliveryUSD || 0);
        delEl.textContent = `${formatBsVE(toOrderBs(delUsdVal))} (${formatRefUsd(delUsdVal)})${order.deliveryKm ? ` · ${order.deliveryKm} km` : ''}`;
        delEl.className = "font-bold";
      }
    }

    setTxt('ticket-total-bs', formatBsVE(totalBs));
    setTxt('ticket-total-usd', `(${formatRefUsd(order.totalUSD || 0)})`);

    setTxt('ticket-pay-method', order.paymentMethod || 'Pago Móvil');
    setTxt('ticket-pay-bank', order.paymentBank || 'Banesco');
    setTxt('ticket-pay-ref', order.paymentRef || order.authCode || '-');
    setTxt('ticket-pay-holder', order.paymentHolder || order.clientName || '-');

    // Botón Imprimir Ticket (imprime limpiamente solo el ticket boutique)
    const printBtn = document.getElementById('btn-print-delivery-note');
    if (printBtn) {
      printBtn.onclick = () => {
        document.body.classList.add('printing-delivery-note');
        window.print();
        setTimeout(() => document.body.classList.remove('printing-delivery-note'), 600);
      };
    }

    // Botón Enviar a WhatsApp Despacho
    const waBtn = document.getElementById('btn-wa-delivery-note');
    if (waBtn) {
      waBtn.onclick = () => {
        const delUsdVal = Number(order.deliveryUSD || 0);
        const delText = order.deliveryType === 'retiro-personal' 
          ? 'Retiro Personal (Sin Costo)' 
          : (order.deliveryType === 'envio-nacional' 
            ? 'Envío Nacional (Cobro a Destino)' 
            : `${formatBsVE(toOrderBs(delUsdVal))} (${formatRefUsd(delUsdVal)})${order.deliveryKm ? ` · ${order.deliveryKm} km` : ''}`);

        const discountLine = (order.vipDiscountUSD > 0)
          ? `🌟 *Ahorro VIP:* -${formatBsVE(toOrderBs(order.vipDiscountUSD))} (-$${Number(order.vipDiscountUSD).toFixed(2)})\n`
          : '';

        const text =
          `🧾 *TIENDAS YOLO® — NOTA DE ENTREGA REGISTRADA*\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `🔖 *Nota:* ${order.id}\n` +
          `🔐 *Código Autenticación:* ${order.authCode}\n` +
          `📅 *Fecha:* ${order.date}\n` +
          `👤 *Cliente:* ${safeClientName}\n` +
          `📱 *Teléfono:* ${safeClientPhone}\n` +
          `📍 *Dirección:* ${addrText}\n` +
          `${order.deliveryCoords ? `🗺️ *GPS:* https://maps.google.com/?q=${order.deliveryCoords.replace(/\s+/g, '')}\n` : ''}` +
          `💳 *Pago:* ${order.paymentMethod} (Ref: ${order.paymentRef || 'S/R'})\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `📦 *Insumos:*\n${(order.items || []).map(i => {
            const totUsd = Number(i.precioUSD || 0) * i.quantity;
            return `• ${i.quantity}x ${i.nombre} (${formatBsVE(toOrderBs(totUsd))} · ${formatRefUsd(totUsd)})`;
          }).join('\n')}\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `${discountLine}` +
          `🚚 *Delivery:* ${delText}\n` +
          `💎 *TOTAL PAGADO:* ${formatBsVE(totalBs)} (${formatRefUsd(order.totalUSD)})\n` +
          `━━━━━━━━━━━━━━━━━━━━\n` +
          `✨ _¡Gracias por preferir a Tiendas Yolo®!_`;

        window.open(`https://wa.me/584146553430?text=${encodeURIComponent(text)}`, '_blank');
      };
    }

    const modal = document.getElementById('modal-delivery-note');
    if (modal) modal.style.display = 'flex';
  }

  // Sincronizador de pedidos con Google Sheets (v38.0: envía ítems estructurados para recálculo y verificación server-side)
  function syncOrderToSheets(order) {
    const structuredItems = (order.items || []).map(i => ({
      id: String(i.id || '').trim(),
      sku: String(i.sku || '').trim(),
      nombre: String(i.nombre || '').trim(),
      tono: String(i.tono || '').trim(),
      quantity: Math.max(1, Math.floor(Number(i.quantity || 1)))
    }));

    const orderData = {
      id: order.id,
      fecha: order.date,
      cliente: order.clientName,
      telefono: order.clientPhone,
      salon: order.clientSalon || "",
      instagram: (state.clientProfile && state.clientProfile.instagram) || "",
      direccion: order.clientAddress,
      tipoEntrega: order.deliveryType,
      modalidadEntrega: order.deliveryType,
      deliveryCoords: order.deliveryCoords || "",
      deliveryDistanceKm: order.deliveryKm || "",
      metodoPago: `${order.paymentMethod}${order.paymentBank ? ' (' + order.paymentBank + ')' : ''}`,
      referenciaPago: order.paymentRef || order.authCode,
      referencia: order.paymentRef || order.authCode,
      titular: order.paymentHolder || order.clientName || "",
      comprobanteURL: order.comprobanteURL || "",
      items: structuredItems,
      notas: `Autenticado: ${order.authCode}`
    };

    callCloudApi('save_order', orderData, 'POST').then(res => {
      if (res && res.success && res.data && res.data.order) {
        const srv = res.data.order;
        order.id = srv.ID_Pedido || order.id;
        order.estado = srv.Estado || 'Pendiente de verificación';
        if (Number(srv.Total_USD) > 0) order.totalUSD = Number(srv.Total_USD);
        if (Number(srv.Total_Bs) > 0) order.totalBs = Number(srv.Total_Bs);
        saveData();
      }
    }).catch(err => console.warn("Sync Sheets error:", err));
  }

  // Sincronizador de cotizaciones con Google Sheets
  function syncQuoteToSheets(quote) {
    const structuredItems = (quote.items || []).map(i => ({
      id: String(i.id || '').trim(),
      sku: String(i.sku || '').trim(),
      nombre: String(i.nombre || '').trim(),
      quantity: Math.max(1, Math.floor(Number(i.quantity || 1)))
    }));
    callCloudApi('save_quote', {
      id: quote.id,
      fecha: quote.date,
      validezDias: 7,
      cliente: quote.clientName,
      telefono: quote.clientPhone,
      salonAcademia: quote.clientSalon,
      items: structuredItems,
      notas: "Cotización formal generada desde la App Tiendas Yolo"
    }, 'POST').catch(err => console.warn("Sync Quote Sheets error:", err));
  }

  // ============================================================================
  // GENERADOR DE COTIZACIÓN FORMAL (PRESUPUESTO PARA SALONES/ACADEMIAS)
  // ============================================================================
  function generateFormalQuote() {
    // Cerrar el drawer del carrito si estuviera abierto
    const cartModal = document.getElementById('cart-drawer-modal');
    if (cartModal) cartModal.style.display = 'none';

    let items = state.cart;
    if (!items || items.length === 0) {
      showToast("🛍️ Tu pedido está vacío. Agrega al carrito los insumos que deseas cotizar antes de generar el presupuesto.", "info");
      const grid = document.getElementById('products-grid-container');
      if (grid) grid.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    const subtotalUSD = items.reduce((sum, item) => sum + (Number(item.precioUSD) * item.quantity), 0);
    const subtotalBs = calcPriceBs(subtotalUSD);
    const deliveryUSD = state.deliveryDistanceKm ? getDeliveryFeeByKm(state.deliveryDistanceKm) : 2.50;
    const deliveryBs = calcPriceBs(deliveryUSD);
    const grandUSD = subtotalUSD + deliveryUSD;
    const grandBs = calcPriceBs(grandUSD);

    const cNameEl = document.getElementById('cart-client-name');
    const cPhoneEl = document.getElementById('cart-client-phone');
    const cSalonEl = document.getElementById('cart-client-salon');
    const cAddrEl = document.getElementById('cart-delivery-address');

    const clientName = stripSheetApostrophe((state.clientProfile && state.clientProfile.name) || (cNameEl ? cNameEl.value.trim() : '') || 'Cliente Solicitante');
    const clientPhone = cleanPhoneDisplay((state.clientProfile && state.clientProfile.phone) || (cPhoneEl ? cPhoneEl.value.trim() : '') || '0414-6553430');
    const clientSalon = stripSheetApostrophe((state.clientProfile && state.clientProfile.salon) || (cSalonEl ? cSalonEl.value.trim() : '') || 'Particular');
    const clientAddress = stripSheetApostrophe((state.clientProfile && state.clientProfile.address) || (cAddrEl ? cAddrEl.value.trim() : '') || 'Maracaibo, Zulia');

    const quoteId = `COT-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    const today = new Date().toLocaleDateString('es-VE');

    document.getElementById('print-quote-id').textContent = quoteId;
    document.getElementById('print-quote-date').textContent = today;
    document.getElementById('print-quote-rate').textContent = 'Bolívares (Bs.) y Ref. $';
    document.getElementById('print-client-name').textContent = clientName;
    document.getElementById('print-client-phone').textContent = clientPhone;
    document.getElementById('print-client-salon').textContent = clientSalon;
    document.getElementById('print-client-address').textContent = clientAddress;

    const tbody = document.getElementById('print-quote-items-body');
    tbody.innerHTML = items.map(item => {
      const unitUsd = Number(item.precioUSD || 0);
      const unitBs = calcPriceBs(unitUsd);
      const itemTotUSD = unitUsd * item.quantity;
      const itemTotBs = calcPriceBs(itemTotUSD);
      return `
        <tr>
          <td class="col-qty">${Number(item.quantity || 1)}</td>
          <td class="col-desc"><strong>${escapeHtmlInline(item.nombre)}</strong></td>
          <td class="col-unit">${formatBsVE(unitBs)}</td>
          <td class="col-total">
            <div><strong>${formatBsVE(itemTotBs)}</strong></div>
            <div class="quote-ref-sub">${formatRefUsd(itemTotUSD)}</div>
          </td>
        </tr>
      `;
    }).join('');

    document.getElementById('print-quote-subtotal-bs').textContent = formatBsVE(subtotalBs);
    document.getElementById('print-quote-subtotal-usd').textContent = formatRefUsd(subtotalUSD);
    document.getElementById('print-quote-delivery-status').textContent = state.deliveryDistanceKm 
      ? `${formatBsVE(deliveryBs)} (${formatRefUsd(deliveryUSD)} · ${state.deliveryDistanceKm} km)` 
      : `${formatBsVE(deliveryBs)} (${formatRefUsd(deliveryUSD)} · según destino)`;
    document.getElementById('print-quote-grand-bs').textContent = formatBsVE(grandBs);
    document.getElementById('print-quote-grand-usd').textContent = formatRefUsd(grandUSD);

    const quoteObj = {
      id: quoteId,
      date: today,
      fecha: today,
      clientName,
      cliente: clientName,
      clientPhone,
      telefono: clientPhone,
      clientSalon,
      salon: clientSalon,
      clientAddress,
      direccion: clientAddress,
      items,
      subtotalUSD,
      deliveryUSD,
      totalUSD: grandUSD,
      totalBs: grandBs,
      createdAt: new Date().toISOString()
    };
    state.quotes.unshift(quoteObj);
    saveData();
    syncQuoteToSheets(quoteObj);

    // Botón para proceder al pago directo desde la cotización
    const payBtn = document.getElementById('btn-quote-proceed-to-pay');
    if (payBtn) {
      payBtn.onclick = () => {
        document.getElementById('modal-quote-viewer').style.display = 'none';
        if (state.cart.length === 0) {
          state.cart = JSON.parse(JSON.stringify(items));
          saveData();
          updateCartUI();
        }
        openPaymentModalFromCart();
      };
    }

    const modal = document.getElementById('modal-quote-viewer');
    if (modal) modal.style.display = 'flex';
  }

  // ============================================================================
  // CLUB YOLO® (CLIENTE FRECUENTE & CUENTA)
  // ============================================================================
  // Formateadores automáticos para Cédula y Usuario de Instagram (Observación de Clienta Yolo)
  function formatCedulaValue(val) {
    if (!val) return '';
    let str = String(val).trim().toUpperCase();
    if (!str) return '';
    const match = str.match(/^([VEJGP])[-_\s]*(.*)$/i);
    let prefix = 'V-';
    let rest = str;
    if (match) {
      prefix = match[1].toUpperCase() + '-';
      rest = match[2];
    } else {
      rest = str.replace(/^[^\d]*/, '');
    }
    const cleanNumbers = rest.replace(/[^0-9]/g, '');
    return cleanNumbers ? prefix + cleanNumbers : '';
  }

  function formatInstagramValue(val) {
    if (!val) return '';
    let str = String(val).trim();
    if (!str) return '';
    str = str.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '');
    str = str.replace(/[/?#].*$/, '');
    str = str.replace(/\s+/g, '');
    const cleanHandle = str.replace(/^@+/, '');
    return cleanHandle ? '@' + cleanHandle : '';
  }

  function setupClientFormAutoFormatters() {
    const inputDoc = document.getElementById('acc-input-doc');
    const inputIg = document.getElementById('acc-input-instagram');

    if (inputDoc) {
      // Auto-rellenar V- al hacer clic si está vacío
      inputDoc.addEventListener('focus', () => {
        if (!inputDoc.value.trim()) {
          inputDoc.value = 'V-';
        }
      });

      // Permitir borrar con retroceso si solo queda el prefijo
      inputDoc.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && (inputDoc.value === 'V-' || inputDoc.value === 'V' || inputDoc.value === 'E-' || inputDoc.value === 'J-' || inputDoc.value === 'G-')) {
          inputDoc.value = '';
          e.preventDefault();
        }
      });

      inputDoc.addEventListener('input', () => {
        let val = inputDoc.value;
        if (!val) return;

        // Si teclea una sola letra inicial de nacionalidad/RIF (V, E, J, G, P)
        if (/^[VEJGPvejgp]$/.test(val)) {
          inputDoc.value = val.toUpperCase() + '-';
          return;
        }

        const match = val.match(/^([VEJGPvejgp])[-_\s]*(.*)$/);
        if (match) {
          const prefix = match[1].toUpperCase() + '-';
          const digits = match[2].replace(/\D/g, '');
          inputDoc.value = digits ? prefix + digits : prefix;
        } else {
          // Si teclea o pega números directamente (ej: 13932700)
          const digits = val.replace(/\D/g, '');
          if (digits) {
            inputDoc.value = 'V-' + digits;
          }
        }
      });

      inputDoc.addEventListener('blur', () => {
        const val = inputDoc.value.trim();
        if (/^[VEJGPvejgp]-?$/i.test(val)) {
          inputDoc.value = '';
        } else if (val) {
          inputDoc.value = formatCedulaValue(val);
        }
      });
    }

    if (inputIg) {
      // Auto-rellenar @ al hacer clic si está vacío
      inputIg.addEventListener('focus', () => {
        if (!inputIg.value.trim()) {
          inputIg.value = '@';
        }
      });

      // Permitir borrar con retroceso si solo queda @
      inputIg.addEventListener('keydown', (e) => {
        if (e.key === 'Backspace' && inputIg.value === '@') {
          inputIg.value = '';
          e.preventDefault();
        }
      });

      inputIg.addEventListener('input', () => {
        let val = inputIg.value;
        if (!val) return;

        // Limpiar URL si pegan enlace completo de Instagram
        val = val.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '');
        val = val.replace(/[/?#].*$/, '');
        val = val.replace(/\s+/g, '');

        const cleanHandle = val.replace(/^@+/, '');
        if (cleanHandle.length > 0) {
          inputIg.value = '@' + cleanHandle;
        } else if (val.includes('@')) {
          inputIg.value = '@';
        }
      });

      inputIg.addEventListener('blur', () => {
        const val = inputIg.value.trim();
        if (val === '@') {
          inputIg.value = '';
        } else if (val) {
          inputIg.value = formatInstagramValue(val);
        }
      });
    }
  }

  function switchClientAuthTab(tabName = 'login', isEditProfile = false) {
    const loginPanel = document.getElementById('account-panel-login');
    const regPanel = document.getElementById('account-panel-register');
    const tabLogin = document.getElementById('btn-auth-tab-login');
    const tabReg = document.getElementById('btn-auth-tab-register');
    const tabsWrap = document.getElementById('client-auth-tabs');
    const pinInput = document.getElementById('acc-input-pin');
    const pinLbl = document.getElementById('acc-pin-label');
    const saveBtn = document.getElementById('btn-save-account-profile');
    const introCard = document.getElementById('register-intro-card');

    const isReg = tabName === 'register';
    if (loginPanel) loginPanel.style.display = isReg ? 'none' : 'block';
    if (regPanel) regPanel.style.display = isReg ? 'block' : 'none';
    if (tabLogin) tabLogin.classList.toggle('active', !isReg);
    if (tabReg) tabReg.classList.toggle('active', isReg);
    if (tabsWrap) tabsWrap.style.display = isEditProfile ? 'none' : 'grid';

    if (pinInput) {
      pinInput.required = !isEditProfile;
      pinInput.value = '';
      pinInput.placeholder = isEditProfile ? 'Dejar vacío para mantener PIN' : 'Ej: 2468';
    }
    if (pinLbl) {
      pinLbl.textContent = isEditProfile ? 'Cambiar PIN (opcional):' : 'PIN Personal (4 dígitos): *';
    }
    if (saveBtn) {
      saveBtn.textContent = isEditProfile ? '💾 Actualizar Mis Datos' : '💾 Guardar Cuenta e Iniciar Sesión';
    }
    if (introCard) {
      introCard.style.display = isEditProfile ? 'none' : 'block';
    }
  }

  function openClientAccountModal(preferredTab = 'login') {
    const modal = document.getElementById('modal-client-account');
    const formView = document.getElementById('account-view-form');
    const profView = document.getElementById('account-view-profile');
    if (!modal) return;

    const fb = document.getElementById('lookup-phone-feedback');
    if (fb) fb.style.display = 'none';

    if (state.clientProfile && state.clientProfile.name) {
      formView.style.display = 'none';
      profView.style.display = 'block';

      const initials = state.clientProfile.name.trim().split(/\s+/).slice(0, 2).map(w => (w[0] || '').toUpperCase()).join('') || '✨';
      const avatarEl = document.getElementById('prof-avatar-initials');
      if (avatarEl) avatarEl.textContent = initials;

      document.getElementById('prof-display-name').textContent = stripSheetApostrophe(state.clientProfile.name);
      const lvlEl = document.getElementById('prof-display-level');
      if (lvlEl) lvlEl.textContent = formatClientLevelLabel(state.clientProfile.level || '🌟 Cliente Yolo');
      const salonClean = stripSheetApostrophe(state.clientProfile.salon);
      const salonText = salonClean ? `Estudio / Empresa: ${salonClean}` : 'Particular';
      const igText = state.clientProfile.instagram ? ` • ${formatInstagramValue(stripSheetApostrophe(state.clientProfile.instagram))}` : '';
      document.getElementById('prof-display-salon').textContent = `${salonText}${igText}`;
      const docText = state.clientProfile.doc ? `Cédula: ${formatCedulaValue(stripSheetApostrophe(state.clientProfile.doc))} | ` : '';
      document.getElementById('prof-display-phone').textContent = `${docText}WhatsApp: ${cleanPhoneDisplay(state.clientProfile.phone)}`;
      document.getElementById('prof-display-address').textContent = `Dirección: ${stripSheetApostrophe(state.clientProfile.address)}`;

      const profGps = document.getElementById('prof-display-gps');
      if (profGps) {
        if (state.clientProfile.gpsCoords) {
          profGps.textContent = `📍 GPS Guardado: ${state.clientProfile.gpsCoords}`;
          profGps.style.display = 'block';
        } else {
          profGps.textContent = '📍 GPS Guardado: Sin fijar (edita tu perfil para guardarlo)';
        }
      }

      // Barra de progreso Club VIP
      const vipMin = Number((state.config && state.config.vipMinOrders) || 5);
      const vipPctDisc = Number((state.config && state.config.vipDiscountPercent) || 10);
      const myCount = Number(state.clientProfile.ordersCount || 0);
      const pct = Math.min(100, Math.round((myCount / Math.max(1, vipMin)) * 100));
      const vipLbl = document.getElementById('prof-vip-progress-label');
      const vipCnt = document.getElementById('prof-vip-progress-count');
      const vipBar = document.getElementById('prof-vip-progress-bar');
      if (vipLbl) {
        vipLbl.textContent = myCount >= vipMin
          ? `🎉 ¡Nivel VIP Desbloqueado! (${vipPctDisc}% desc. automático)`
          : `Progreso Club VIP (${vipPctDisc}% desc. al llegar a ${vipMin} pedidos)`;
      }
      if (vipCnt) vipCnt.textContent = `${myCount} / ${vipMin} pedidos`;
      if (vipBar) vipBar.style.width = `${pct}%`;

      // Historial combinado (local + sincronizado de la nube)
      const historyList = document.getElementById('account-orders-history-list');
      const myDigits = normalizeClientPhoneDigits(state.clientProfile.phone);
      const localOrders = (state.orders || []).filter(o =>
        normalizeClientPhoneDigits(o.clientPhone) === myDigits || o.clientName === state.clientProfile.name
      );
      const cloudOrders = Array.isArray(state.clientCloudOrders) ? state.clientCloudOrders : [];
      const orderMap = new Map();
      localOrders.forEach(o => orderMap.set(o.id, Object.assign({ hasLocalTicket: true }, o)));
      cloudOrders.forEach(co => {
        if (!orderMap.has(co.id)) orderMap.set(co.id, Object.assign({ hasLocalTicket: false }, co));
      });
      const mergedOrders = Array.from(orderMap.values());

      if (mergedOrders.length === 0) {
        historyList.innerHTML = `<p style="color:var(--text-muted); font-size:0.8rem;">Aún no tienes notas de entrega registradas.</p>`;
      } else {
        historyList.innerHTML = mergedOrders.map(o => {
          const histBs = Number(o.totalBs || calcPriceBs(o.totalUSD || 0));
          return `
          <div class="order-history-card">
            <div class="history-card-info">
              <strong>${escapeHtmlInline(o.id)} • ${formatBsVE(histBs)} (${formatRefUsd(o.totalUSD || 0)})</strong>
              <span>${escapeHtmlInline(o.date || '')} • ${escapeHtmlInline(o.paymentMethod || '')}${o.estado ? ' · ' + escapeHtmlInline(o.estado) : ''}</span>
            </div>
            ${o.hasLocalTicket
              ? `<button class="btn-history-view" onclick="window.YoloApp.viewPastTicket('${escapeHtmlInline(o.id)}')">Ver Ticket</button>`
              : `<span style="font-size:0.72rem; font-weight:700; color:var(--ty-primary-dark); background:var(--bg-subtle); padding:4px 9px; border-radius:999px;">☁️ Nube</span>`}
          </div>
        `;
        }).join('');
      }
    } else {
      formView.style.display = 'block';
      profView.style.display = 'none';
      const targetTab = (typeof preferredTab === 'string' && preferredTab === 'register') ? 'register' : 'login';
      switchClientAuthTab(targetTab, false);
    }

    modal.style.display = 'flex';
  }

  // Inicio de sesión persistente de clienta (WhatsApp + PIN personal en la nube con respaldo local)
  async function handleClientLoginSubmit(e) {
    e.preventDefault();
    const phoneInput = document.getElementById('login-phone-input');
    const pinInput = document.getElementById('login-pin-input');
    const keepBox = document.getElementById('login-keep-session');
    const submitBtn = document.getElementById('btn-submit-client-login');
    const feedbackEl = document.getElementById('lookup-phone-feedback');

    const rawPhone = phoneInput ? phoneInput.value.trim() : '';
    const rawPin = pinInput ? pinInput.value.trim() : '';
    const keepSignedIn = keepBox ? keepBox.checked : true;
    const cleanDigits = normalizeClientPhoneDigits(rawPhone);

    const showFeedback = (isOk, htmlMsg) => {
      if (!feedbackEl) return;
      feedbackEl.style.display = 'block';
      feedbackEl.className = `auth-phone-feedback ${isOk ? 'success' : 'error'}`;
      feedbackEl.innerHTML = htmlMsg;
    };

    if (!cleanDigits || cleanDigits.length < 7) {
      showFeedback(false, '❌ Ingresa un número de WhatsApp válido (al menos 7 dígitos).');
      return;
    }
    if (!rawPin || rawPin.length < 4) {
      showFeedback(false, '❌ Ingresa tu PIN personal de al menos 4 dígitos.');
      return;
    }

    const pinHash = hashClientPin(rawPhone, rawPin);
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '⏳ Verificando tu cuenta...'; }

    try {
      // 1. Validar en la nube (Google Sheets v3.0 PBKDF2 + Token firmado)
      const cloudRes = await callCloudApi('client_login', { phone: rawPhone, pin: rawPin, pinHash }, 'POST');
      if (cloudRes && (cloudRes.code === 'RATE_LIMITED' || cloudRes.status === 429)) {
        showFeedback(false, `🛡️ ${escapeHtmlInline(cloudRes.error || 'Demasiados intentos fallidos. Espera unos minutos.')}`);
        return;
      }
      if (cloudRes && cloudRes.success && cloudRes.data) {
        if (cloudRes.data.authenticated && cloudRes.data.client) {
          const issuedToken = cloudRes.data.clientToken || '';
          const profile = Object.assign({}, cloudRes.data.client, {
            clientToken: issuedToken,
            pinHash: issuedToken ? '' : pinHash
          });
          if (Array.isArray(cloudRes.data.orders)) state.clientCloudOrders = cloudRes.data.orders;
          await saveClientSessionDurable(profile, keepSignedIn);
          updateClientStatusBadge();
          autoPrefillCartFromProfile(true);
          updateCartUI();
          showFeedback(true, cloudRes.data.claimed
            ? `✨ ¡Cuenta activada, <strong>${escapeHtmlInline(profile.name)}</strong>! Tu PIN quedó guardado para futuros ingresos.`
            : `✨ ¡Te damos la bienvenida de nuevo, <strong>${escapeHtmlInline(profile.name)}</strong>! Sesión persistente iniciada.`);
          showToast(`🌸 ¡Hola, ${profile.name}! Tus datos y GPS están listos.`, 'success');
          setTimeout(() => openClientAccountModal(), 700);
          return;
        }
        if (cloudRes.data.found && !cloudRes.data.authenticated) {
          showFeedback(false, `❌ ${escapeHtmlInline(cloudRes.data.error || 'PIN incorrecto para este número.')}`);
          return;
        }
      }

      // 2. Respaldo local (si está offline o Code.gs aún está en v2.2)
      let localClients = [];
      try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
        localClients = stored.clients || [];
      } catch (err) {}
      if (state.clients && state.clients.length > 0) localClients = state.clients;

      const localFound = localClients.find(c => normalizeClientPhoneDigits(c.telefono || '') === cleanDigits);
      if (localFound) {
        if (localFound.pinHash && localFound.pinHash !== pinHash) {
          showFeedback(false, '❌ PIN incorrecto para este número de WhatsApp.');
          return;
        }
        localFound.pinHash = localFound.pinHash || pinHash;
        const profile = {
          id: localFound.id || '',
          name: stripSheetApostrophe(localFound.nombre || 'Cliente'),
          phone: cleanPhoneDisplay(localFound.telefono || rawPhone),
          doc: formatCedulaValue(stripSheetApostrophe(localFound.cedula || '')),
          salon: stripSheetApostrophe(localFound.salonNegocio || ''),
          instagram: formatInstagramValue(stripSheetApostrophe(localFound.instagram || '')),
          address: stripSheetApostrophe(localFound.zonaMaracaibo || 'Maracaibo'),
          gpsCoords: stripSheetApostrophe(localFound.gpsCoords || ''),
          level: formatClientLevelLabel(localFound.nivelFidelidad || '🌟 Cliente Yolo'),
          ordersCount: Number(localFound.totalPedidos || 0),
          totalCompradoUSD: Number(localFound.totalCompradoUSD || 0),
          pinHash
        };
        await saveClientSessionDurable(profile, keepSignedIn);
        saveClientToCrm(profile, true);
        updateClientStatusBadge();
        autoPrefillCartFromProfile(true);
        updateCartUI();
        showFeedback(true, `✨ ¡Te damos la bienvenida, <strong>${escapeHtmlInline(profile.name)}</strong>! Sesión iniciada en este dispositivo.`);
        showToast(`🌸 ¡Hola, ${profile.name}!`, 'success');
        setTimeout(() => openClientAccountModal(), 700);
        return;
      }

      // 3. No existe cuenta todavía -> facilitar registro con teléfono ya prellenado
      showFeedback(false, 'ℹ️ No encontramos una cuenta registrada con este WhatsApp. Toca <strong>✨ Crear Cuenta</strong> arriba para registrarte en 20 segundos.');
      const regPhone = document.getElementById('acc-input-phone');
      if (regPhone) regPhone.value = rawPhone;
    } finally {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = '🔓 Iniciar Sesión en mi Cuenta'; }
    }
  }

  async function handleProfileSubmit(e) {
    e.preventDefault();
    const isEditing = !!(state.clientProfile && state.clientProfile.name);
    const name = document.getElementById('acc-input-name').value.trim();
    const phone = document.getElementById('acc-input-phone').value.trim();
    const rawPin = document.getElementById('acc-input-pin') ? document.getElementById('acc-input-pin').value.trim() : '';
    let doc = document.getElementById('acc-input-doc').value.trim();
    if (doc) {
      doc = formatCedulaValue(doc);
      if (/^[VEJGPvejgp]-?$/.test(doc)) doc = '';
    }
    const salon = document.getElementById('acc-input-salon').value.trim();
    let instagram = document.getElementById('acc-input-instagram').value.trim();
    if (instagram) {
      instagram = formatInstagramValue(instagram);
      if (instagram === '@') instagram = '';
    }
    const address = document.getElementById('acc-input-address').value.trim();
    const gpsCoords = document.getElementById('acc-input-gps') ? document.getElementById('acc-input-gps').value.trim() : '';

    if (!isEditing && rawPin.length < 4) {
      showToast('⚠️ Crea un PIN personal de al menos 4 dígitos para proteger tu cuenta.', 'warning');
      const pEl = document.getElementById('acc-input-pin');
      if (pEl) pEl.focus();
      return;
    }
    if (isEditing && rawPin.length > 0 && rawPin.length < 4) {
      showToast('⚠️ El nuevo PIN debe tener al menos 4 dígitos.', 'warning');
      return;
    }

    const prevPinHash = (state.clientProfile && state.clientProfile.pinHash) || '';
    const nextPinHash = rawPin ? hashClientPin(phone, rawPin) : prevPinHash;
    const submitBtn = document.getElementById('btn-save-account-profile');
    if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = '☁️ Guardando tu cuenta...'; }

    try {
      const profile = {
        id: (state.clientProfile && state.clientProfile.id) || '',
        name, phone, doc, salon, instagram, address, gpsCoords,
        level: formatClientLevelLabel((state.clientProfile && state.clientProfile.level) || '🌟 Cliente Yolo'),
        ordersCount: (state.clientProfile && state.clientProfile.ordersCount) || 0,
        totalCompradoUSD: (state.clientProfile && state.clientProfile.totalCompradoUSD) || 0,
        pinHash: nextPinHash
      };

      // Registro/actualización en nube (Code.gs v3.0 PBKDF2 + clientToken)
      const cloudRes = await callCloudApi('client_register', {
        mode: isEditing ? 'update' : 'register',
        nombre: name,
        telefono: phone,
        cedula: doc,
        salonNegocio: salon,
        instagram,
        zonaMaracaibo: address,
        gpsCoords,
        pin: rawPin || '',
        pinHash: nextPinHash,
        prevPinHash
      }, 'POST');

      if (cloudRes && cloudRes.success && cloudRes.data) {
        if (cloudRes.data.ok === false && cloudRes.data.exists) {
          showToast('⚠️ Ya existe una cuenta con ese WhatsApp. Inicia sesión con tu PIN.', 'warning');
          switchClientAuthTab('login', false);
          const lp = document.getElementById('login-phone-input');
          if (lp) lp.value = phone;
          return;
        }
        if (cloudRes.data.ok && cloudRes.data.client) {
          const issuedToken = cloudRes.data.clientToken || (state.clientProfile && state.clientProfile.clientToken) || '';
          Object.assign(profile, cloudRes.data.client, {
            clientToken: issuedToken,
            pinHash: issuedToken ? '' : nextPinHash
          });
          if (Array.isArray(cloudRes.data.orders)) state.clientCloudOrders = cloudRes.data.orders;
        }
      }

      await saveClientSessionDurable(profile, true);
      saveClientToCrm(profile, true);
      updateClientStatusBadge();
      autoPrefillCartFromProfile(true);
      updateCartUI();
      openClientAccountModal();
      showToast(isEditing ? '✅ ¡Datos actualizados y sincronizados!' : '🌸 ¡Cuenta creada! Tu sesión quedará guardada en la App.', 'success');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = isEditing ? '💾 Actualizar Mis Datos' : '💾 Guardar Cuenta e Iniciar Sesión';
      }
    }
  }

  // Guardar y sincronizar clientas automáticamente con el CRM de Tiendas Yolo
  function saveClientToCrm(profile, localOnly = false) {
    if (!profile || !profile.phone) return;
    try {
      const existingData = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      const clients = existingData.clients || [];
      const cleanPhone = normalizeClientPhoneDigits(profile.phone || '');
      const idx = clients.findIndex(c => {
        const cPhone = normalizeClientPhoneDigits(c.telefono || '');
        return (cPhone && cleanPhone && cPhone === cleanPhone) ||
               (c.nombre && profile.name && c.nombre.trim().toLowerCase() === profile.name.trim().toLowerCase());
      });

      const ordersCount = profile.ordersCount !== undefined ? profile.ordersCount : (idx >= 0 ? (clients[idx].totalPedidos || 1) : 1);
      const prevSpent = idx >= 0 ? (clients[idx].totalCompradoUSD || 0) : 0;
      const addSpent = profile.orderTotalUSD ? Number(profile.orderTotalUSD) : 0;

      const maxCli = clients.reduce((mx, c) => {
        const m = String((c && c.id) || '').match(/^CLI-(\d+)$/i);
        return m ? Math.max(mx, parseInt(m[1], 10) || 0) : mx;
      }, 0);
      const clientRecord = {
        id: profile.id || (idx >= 0 ? clients[idx].id : `CLI-${String(maxCli + 1).padStart(3, '0')}`),
        nombre: stripSheetApostrophe(profile.name || (idx >= 0 ? clients[idx].nombre : 'Cliente')),
        telefono: cleanPhoneDisplay(profile.phone),
        cedula: stripSheetApostrophe(profile.doc || (idx >= 0 ? clients[idx].cedula : '')),
        salonNegocio: stripSheetApostrophe(profile.salon || (idx >= 0 ? clients[idx].salonNegocio : 'Particular')),
        zonaMaracaibo: stripSheetApostrophe(profile.address || (idx >= 0 ? clients[idx].zonaMaracaibo : 'Maracaibo')),
        gpsCoords: stripSheetApostrophe(profile.gpsCoords || (idx >= 0 ? clients[idx].gpsCoords : '')),
        nivelFidelidad: formatClientLevelLabel(profile.level || (idx >= 0 ? clients[idx].nivelFidelidad : '🌟 Cliente Yolo')),
        totalPedidos: ordersCount,
        totalCompradoUSD: prevSpent + addSpent,
        instagram: stripSheetApostrophe(profile.instagram || (idx >= 0 ? clients[idx].instagram : '')),
        pinHash: profile.pinHash || (idx >= 0 ? clients[idx].pinHash : '')
      };

      if (idx >= 0) {
        clients[idx] = Object.assign({}, clients[idx], clientRecord);
      } else {
        clients.push(clientRecord);
      }

      existingData.clients = clients;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(existingData));

      if (localOnly) return;

      // Sincronizar en segundo plano con Google Sheets (TY_Clientes)
      callCloudApi('save_client', clientRecord, 'POST').catch(err => console.warn("Sync CRM Client error:", err));
    } catch(err) {
      console.warn("Error guardando cliente en CRM:", err);
    }
  }

  function handleAutofillCart() {
    if (!state.clientProfile) return;
    document.getElementById('cart-client-name').value = state.clientProfile.name || '';
    document.getElementById('cart-client-phone').value = state.clientProfile.phone || '';
    document.getElementById('cart-client-salon').value = state.clientProfile.salon || '';
    if (document.getElementById('cart-client-delivery-address')) {
      document.getElementById('cart-client-delivery-address').value = state.clientProfile.address || '';
    }
    document.getElementById('cart-delivery-address').value = state.clientProfile.address || '';
    if (state.clientProfile.gpsCoords) {
      const coordsInput = document.getElementById('cart-delivery-coords');
      if (coordsInput) {
        coordsInput.value = state.clientProfile.gpsCoords;
        if (typeof window.updateDeliveryDistanceCalc === 'function') {
          window.updateDeliveryDistanceCalc();
        } else if (typeof updateDeliveryDistanceCalc === 'function') {
          updateDeliveryDistanceCalc();
        }
      }
    }
    showToast("✨ Datos y GPS autocompletados desde tu perfil", "success");
  }

  // ============================================================================
  // MODO EDITOR EN VIVO (WYSIWYG & GESTOR DE PRODUCTOS/FOTOS)
  // ============================================================================
  // Lista de selectores editables en modo edición
  const EDITABLE_SELECTORS = [
    '[data-editable="true"]',
    '.hero-headline',
    '.hero-description',
    '.quote-text',
    '.quote-author',
    '.catalog-section-title',
    '.footer-title',
    '.footer-desc',
    '.social-hub-btn .hub-title',
    '.social-hub-btn .hub-sub',
    '.product-title',
    '.product-desc'
  ].join(', ');

  function toggleLiveEditMode() {
    state.isEditMode = !state.isEditMode;
    const body = document.body;
    const textEl = document.getElementById('editor-btn-text');
    const toggleBtn = document.getElementById('btn-toggle-editor');

    if (state.isEditMode) {
      body.classList.add('editor-mode-active');
      if (toggleBtn) toggleBtn.classList.add('active');
      if (textEl) textEl.textContent = 'Edición: ON';
      
      document.querySelectorAll(EDITABLE_SELECTORS).forEach((el, index) => {
        el.contentEditable = "true";
        if (!el.id && !el.closest('.product-card')) {
          el.id = `ty-auto-edit-${index}`;
        }
        el.setAttribute('data-editable', 'true');
      });

      renderProducts();
      showToast("✏️ Modo Edición: ON. Haz clic en cualquier texto o producto para editar o eliminar.", "success");
    } else {
      body.classList.remove('editor-mode-active');
      if (toggleBtn) toggleBtn.classList.remove('active');
      if (textEl) textEl.textContent = 'Edición: OFF';

      document.querySelectorAll(EDITABLE_SELECTORS).forEach(el => {
        el.contentEditable = "false";
      });

      renderProducts();
      showToast("👁️ Modo Edición: OFF. Vista cliente activada.", "info");
    }
  }

  async function saveEditsToStorage() {
    // Si el modal de edición de producto está abierto, guardar ese formulario directamente
    const prodModal = document.getElementById('modal-product-editor');
    if (prodModal && prodModal.style.display === 'flex') {
      const form = document.getElementById('form-product-editor');
      if (form) {
        await handleProductEditorSave({ preventDefault: () => {} });
        return;
      }
    }

    const edits = {};
    document.querySelectorAll('[data-editable="true"]').forEach(el => {
      if (el.id && !el.closest('.product-card')) {
        edits[el.id] = sanitizeLandingPlainText(el.textContent);
      }
    });

    const editedProducts = [];
    // Guardar cambios directos de productos editados en vivo en tarjetas
    document.querySelectorAll('.product-card').forEach(card => {
      const prodId = card.dataset.productId;
      const prod = state.products.find(p => p.id === prodId);
      if (prod) {
        let changed = false;
        const titleEl = card.querySelector('.product-title');
        const descEl = card.querySelector('.product-desc');
        const priceEl = card.querySelector('.price-usd');
        if (titleEl && titleEl.textContent.trim() && titleEl.textContent.trim() !== prod.nombre) {
          prod.nombre = titleEl.textContent.trim();
          changed = true;
        }
        if (descEl && descEl.textContent.trim() !== (prod.descripcion || '')) {
          prod.descripcion = descEl.textContent.trim();
          changed = true;
        }
        // El precio base (Binance $) solo se edita desde el modal de producto para nunca sobreescribirlo con el monto ajustado BCV
        if (changed) editedProducts.push(prod);
      }
    });

    localStorage.setItem(EDITS_STORAGE_KEY, JSON.stringify(edits));
    saveData();
    renderCategories();
    renderProducts();
    showToast("☁️ Sincronizando cambios en la nube...", "info");

    const r1 = await callCloudApi('save_landing_edits', { edits }, 'POST');
    for (const p of editedProducts) {
      await callCloudApi('save_product', p, 'POST');
    }
    if (r1 && r1.success) {
      showToast("☁️ ¡Cambios guardados permanentemente en la nube!", "success");
    } else {
      showToast("💾 Guardado local (verifica actualización de Code.gs para sincronizar en la nube).", "info");
    }
  }

  function loadEditsFromStorage() {
    try {
      const saved = localStorage.getItem(EDITS_STORAGE_KEY);
      if (saved) {
        const edits = JSON.parse(saved);
        for (let id in edits) {
          if (!Object.prototype.hasOwnProperty.call(edits, id)) continue;
          const el = document.getElementById(id);
          if (el) el.textContent = sanitizeLandingPlainText(edits[id]);
        }
      }
    } catch (e) { }
  }

  // ============================================================================
  // ENCUADRADOR INTERACTIVO 1080×1080 (ZOOM, ARRASTRE, ROTACIÓN Y FONDO)
  // ============================================================================
  const cropperState = {
    img: null,
    scale: 1,
    baseScale: 1,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    bgColor: '#ffffff',
    isDragging: false,
    startX: 0,
    startY: 0,
    onConfirm: null
  };

  function drawCropperCanvas() {
    const canvas = document.getElementById('cropper-canvas');
    if (!canvas || !cropperState.img) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    ctx.save();
    ctx.fillStyle = cropperState.bgColor || '#ffffff';
    ctx.fillRect(0, 0, size, size);

    ctx.translate(size / 2 + cropperState.offsetX, size / 2 + cropperState.offsetY);
    ctx.rotate((cropperState.rotation * Math.PI) / 180);
    const totalScale = cropperState.baseScale * cropperState.scale;
    const drawW = cropperState.img.width * totalScale;
    const drawH = cropperState.img.height * totalScale;
    ctx.drawImage(cropperState.img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  function exportCropper1080() {
    if (!cropperState.img) return null;
    const previewCanvas = document.getElementById('cropper-canvas');
    const previewSize = previewCanvas ? previewCanvas.width : 600;
    const OUT_SIZE = 1080;
    const ratio = OUT_SIZE / previewSize;

    const outCanvas = document.createElement('canvas');
    outCanvas.width = OUT_SIZE;
    outCanvas.height = OUT_SIZE;
    const ctx = outCanvas.getContext('2d');
    ctx.fillStyle = cropperState.bgColor || '#ffffff';
    ctx.fillRect(0, 0, OUT_SIZE, OUT_SIZE);

    ctx.save();
    ctx.translate(OUT_SIZE / 2 + cropperState.offsetX * ratio, OUT_SIZE / 2 + cropperState.offsetY * ratio);
    ctx.rotate((cropperState.rotation * Math.PI) / 180);
    const totalScale = cropperState.baseScale * cropperState.scale * ratio;
    const drawW = cropperState.img.width * totalScale;
    const drawH = cropperState.img.height * totalScale;
    ctx.drawImage(cropperState.img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
    return outCanvas.toDataURL('image/jpeg', 0.88);
  }

  function setCropperZoomUI(newScale) {
    const clamped = Math.max(0.45, Math.min(3, Number(newScale) || 1));
    cropperState.scale = clamped;
    const slider = document.getElementById('cropper-zoom-slider');
    const label = document.getElementById('cropper-zoom-label');
    if (slider) slider.value = clamped.toFixed(2);
    if (label) label.textContent = `${Math.round(clamped * 100)}%`;
    drawCropperCanvas();
  }

  function fitCropperImage(mode = 'contain') {
    const canvas = document.getElementById('cropper-canvas');
    if (!canvas || !cropperState.img) return;
    const size = canvas.width;
    const isRotated = (Math.abs(cropperState.rotation) % 180) === 90;
    const iw = isRotated ? cropperState.img.height : cropperState.img.width;
    const ih = isRotated ? cropperState.img.width : cropperState.img.height;
    const containScale = Math.min(size / iw, size / ih);
    const coverScale = Math.max(size / iw, size / ih);
    cropperState.baseScale = containScale;
    cropperState.offsetX = 0;
    cropperState.offsetY = 0;
    const targetZoom = mode === 'cover' ? Math.min(3, coverScale / containScale) : 1;
    setCropperZoomUI(targetZoom);
  }

  function openPhotoCropperModal(file, onConfirmCallback) {
    if (!file) return;
    const modal = document.getElementById('modal-photo-cropper');
    if (!modal) {
      compressAndReadImage(file, onConfirmCallback);
      return;
    }
    const reader = new FileReader();
    reader.onload = function (evt) {
      const img = new Image();
      img.onload = function () {
        cropperState.img = img;
        cropperState.rotation = 0;
        cropperState.bgColor = '#ffffff';
        cropperState.onConfirm = onConfirmCallback;
        document.querySelectorAll('#modal-photo-cropper .cropper-bg-dot').forEach(dot => {
          dot.classList.toggle('active', dot.dataset.cropBg === '#ffffff');
        });
        const aspect = img.width / Math.max(1, img.height);
        // Si la foto ya es casi cuadrada, llenar el cuadro; si es rectangular, encajar completa sin cortes
        fitCropperImage((aspect >= 0.88 && aspect <= 1.14) ? 'cover' : 'contain');
        modal.style.display = 'flex';
      };
      img.src = evt.target.result;
    };
    reader.readAsDataURL(file);
  }

  function initPhotoCropperControls() {
    const modal = document.getElementById('modal-photo-cropper');
    const stage = document.getElementById('cropper-stage-wrap');
    const slider = document.getElementById('cropper-zoom-slider');
    const btnIn = document.getElementById('btn-cropper-zoom-in');
    const btnOut = document.getElementById('btn-cropper-zoom-out');
    const btnFit = document.getElementById('btn-cropper-fit');
    const btnFill = document.getElementById('btn-cropper-fill');
    const btnRot = document.getElementById('btn-cropper-rotate');
    const btnCancel = document.getElementById('btn-cropper-cancel');
    const btnClose = document.getElementById('btn-cropper-close');
    const btnConfirm = document.getElementById('btn-cropper-confirm');

    const closeCropper = () => {
      if (modal) modal.style.display = 'none';
      cropperState.onConfirm = null;
    };

    if (btnCancel) btnCancel.addEventListener('click', closeCropper);
    if (btnClose) btnClose.addEventListener('click', closeCropper);
    if (slider) slider.addEventListener('input', () => setCropperZoomUI(parseFloat(slider.value)));
    if (btnIn) btnIn.addEventListener('click', () => setCropperZoomUI(cropperState.scale + 0.12));
    if (btnOut) btnOut.addEventListener('click', () => setCropperZoomUI(cropperState.scale - 0.12));
    if (btnFit) btnFit.addEventListener('click', () => fitCropperImage('contain'));
    if (btnFill) btnFill.addEventListener('click', () => fitCropperImage('cover'));
    if (btnRot) {
      btnRot.addEventListener('click', () => {
        cropperState.rotation = (cropperState.rotation + 90) % 360;
        fitCropperImage('contain');
      });
    }

    document.querySelectorAll('#modal-photo-cropper .cropper-bg-dot').forEach(dot => {
      dot.addEventListener('click', () => {
        cropperState.bgColor = dot.dataset.cropBg || '#ffffff';
        document.querySelectorAll('#modal-photo-cropper .cropper-bg-dot').forEach(d => d.classList.remove('active'));
        dot.classList.add('active');
        drawCropperCanvas();
      });
    });

    if (stage) {
      const getCanvasRatio = () => {
        const c = document.getElementById('cropper-canvas');
        const rect = stage.getBoundingClientRect();
        return (c && rect.width > 0) ? (c.width / rect.width) : 2;
      };
      stage.addEventListener('pointerdown', (e) => {
        cropperState.isDragging = true;
        cropperState.startX = e.clientX;
        cropperState.startY = e.clientY;
        try { stage.setPointerCapture(e.pointerId); } catch (err) {}
      });
      stage.addEventListener('pointermove', (e) => {
        if (!cropperState.isDragging) return;
        const r = getCanvasRatio();
        cropperState.offsetX += (e.clientX - cropperState.startX) * r;
        cropperState.offsetY += (e.clientY - cropperState.startY) * r;
        cropperState.startX = e.clientX;
        cropperState.startY = e.clientY;
        drawCropperCanvas();
      });
      const stopDrag = () => { cropperState.isDragging = false; };
      stage.addEventListener('pointerup', stopDrag);
      stage.addEventListener('pointercancel', stopDrag);
      stage.addEventListener('wheel', (e) => {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.08 : -0.08;
        setCropperZoomUI(cropperState.scale + delta);
      }, { passive: false });
    }

    if (btnConfirm) {
      btnConfirm.addEventListener('click', () => {
        const dataUrl = exportCropper1080();
        const cb = cropperState.onConfirm;
        closeCropper();
        if (dataUrl && typeof cb === 'function') cb(dataUrl);
      });
    }
  }

  // Galería multi-foto temporal en el editor web
  let editorGalleryUrls = [];

  function ensureCategoryOptionExists(selectEl, catValue) {
    if (!selectEl || !catValue) return;
    const exists = Array.from(selectEl.options).some(o => o.value === catValue);
    if (!exists) {
      const opt = document.createElement('option');
      opt.value = catValue;
      opt.textContent = catValue;
      selectEl.appendChild(opt);
    }
  }

  function renderEditorGallery() {
    const container = document.getElementById('pe-gallery-container');
    if (!container) return;
    if (!editorGalleryUrls || editorGalleryUrls.length === 0) {
      container.innerHTML = '<div class="pe-gallery-empty">Sin fotos adicionales aún. Pulsa <strong>+ Añadir Foto</strong> para agregar más ángulos.</div>';
      return;
    }
    container.innerHTML = editorGalleryUrls.map((url, idx) => `
      <div class="pe-gallery-item">
        <img src="${sanitizeUrlAttr(resolveImgPath(url))}" alt="Foto ${idx + 2}" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='logo-yolo.png'">
        <div class="pe-gallery-item-actions">
          <button type="button" class="pe-gallery-mini-btn" data-gal-main="${idx}" title="Usar como foto principal">⭐</button>
          <button type="button" class="pe-gallery-mini-btn del" data-gal-del="${idx}" title="Quitar foto">✕</button>
        </div>
      </div>
    `).join('');

    container.querySelectorAll('[data-gal-main]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.galMain);
        const picked = editorGalleryUrls[idx];
        const mainInp = document.getElementById('pe-input-img');
        const mainPrev = document.getElementById('pe-img-preview');
        if (!picked || !mainInp) return;
        const prevMain = mainInp.value.trim();
        mainInp.value = picked;
        if (mainPrev) mainPrev.src = resolveImgPath(picked);
        editorGalleryUrls.splice(idx, 1);
        if (prevMain && prevMain !== 'logo-yolo.png' && prevMain !== picked) {
          editorGalleryUrls.unshift(prevMain);
        }
        renderEditorGallery();
        showToast('⭐ Foto establecida como principal.', 'success');
      });
    });

    container.querySelectorAll('[data-gal-del]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.galDel);
        editorGalleryUrls.splice(idx, 1);
        renderEditorGallery();
      });
    });
  }

  function openEditProduct(prodId, focusPrice = false) {
    const prod = state.products.find(p => p.id === prodId);
    if (!prod) return;

    const targetCat = prod.categoria || 'Esmaltes Semipermanentes';
    populateEditorCategorySelect(targetCat);
    const catSel = document.getElementById('pe-input-cat');
    ensureCategoryOptionExists(catSel, targetCat);

    document.getElementById('pe-input-id').value = prod.id;
    document.getElementById('pe-input-name').value = prod.nombre;
    if (catSel) catSel.value = targetCat;
    document.getElementById('pe-input-sku').value = prod.sku || '';
    document.getElementById('pe-input-price').value = prod.precioUSD;
    document.getElementById('pe-input-cost').value = prod.costoUSD || '';
    document.getElementById('pe-input-stock').value = prod.stockActual || 0;
    document.getElementById('pe-input-desc').value = prod.descripcion || '';
    document.getElementById('pe-input-img').value = prod.imagenURL || 'logo-yolo.png';
    document.getElementById('pe-img-preview').src = resolveImgPath(prod.imagenURL || 'logo-yolo.png');
    const upSt = document.getElementById('pe-upload-status');
    if (upSt) upSt.textContent = '';

    document.getElementById('prod-editor-modal-title').textContent = "✏️ Editar Producto";
    document.getElementById('btn-pe-delete-prod').style.display = 'inline-block';

    // Cargar galería adicional
    editorGalleryUrls = Array.isArray(prod.galeria) ? prod.galeria.filter(Boolean) : [];
    renderEditorGallery();

    // Cargar gestor de tonos con fotos
    renderEditorTones(prod.colores || []);
    updateEditorBcvPreview();
    const pePriceInp = document.getElementById('pe-input-price');
    if (pePriceInp && !pePriceInp.dataset.hasBcvPreview) {
      pePriceInp.dataset.hasBcvPreview = 'true';
      pePriceInp.addEventListener('input', updateEditorBcvPreview);
    }

    document.getElementById('modal-product-editor').style.display = 'flex';
    if (focusPrice && pePriceInp) {
      setTimeout(() => { pePriceInp.focus(); pePriceInp.select(); }, 80);
    }
  }

  function renderEditorTones(tonesList) {
    const container = document.getElementById('pe-tones-container');
    if (!container) return;
    container.innerHTML = '';

    tonesList.forEach((tone) => {
      addToneEditorRow(tone.nombre || '', tone.hex || '#111827', tone.imagenURL || '');
    });

    const addBtn = document.getElementById('btn-add-tone-row');
    if (addBtn) {
      addBtn.onclick = () => addToneEditorRow('', '#d585ac', '');
    }
  }

  function addToneEditorRow(name = '', hex = '#d585ac', imgUrl = '') {
    const container = document.getElementById('pe-tones-container');
    if (!container) return;

    const safeName = escapeHtmlInline(name || '');
    const safeImg = sanitizeUrlAttr(imgUrl || '');
    const safeHex = sanitizeCssColor(hex || '#d585ac');
    const safeThumb = sanitizeUrlAttr(resolveImgPath(imgUrl || 'logo-yolo.png'));
    const hasCustomPhoto = !!(imgUrl && imgUrl !== 'logo-yolo.png');

    const row = document.createElement('div');
    row.className = 'pe-tone-row';
    row.innerHTML = `
      <div class="pe-tone-row-top">
        <input type="color" class="pe-tone-color" value="${safeHex}" title="Elegir color del tono">
        <input type="text" class="pe-tone-name form-input" value="${safeName}" placeholder="Nombre del tono / color (ej: Rosado, Blanco, Nude)">
        <button type="button" class="btn-delete-tone" title="Eliminar tono">✕</button>
      </div>
      <div class="pe-tone-row-bottom">
        <div class="pe-tone-img-wrap">
          <img src="${safeThumb}" alt="Tono" class="pe-tone-thumb" referrerpolicy="no-referrer" onerror="this.onerror=null; this.src='logo-yolo.png'">
          <label class="pe-tone-upload-btn" title="Subir y encuadrar foto para este color">
            📷 ${hasCustomPhoto ? 'Cambiar foto' : 'Subir foto (1080×1080)'}
            <input type="file" class="pe-tone-file-input" accept="image/*" style="display:none;">
          </label>
          <span class="pe-tone-photo-status">${hasCustomPhoto ? '✅ Foto lista' : 'Usará foto principal'}</span>
          <input type="hidden" class="pe-tone-img" value="${safeImg}">
        </div>
      </div>
    `;

    const fileInput = row.querySelector('.pe-tone-file-input');
    const imgInput = row.querySelector('.pe-tone-img');
    const thumbImg = row.querySelector('.pe-tone-thumb');
    const statusLbl = row.querySelector('.pe-tone-photo-status');
    const delBtn = row.querySelector('.btn-delete-tone');

    if (fileInput) {
      fileInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const prevToneUrl = imgInput.value.trim();
        const prodId = document.getElementById('pe-input-id') ? document.getElementById('pe-input-id').value : '';
        openPhotoCropperModal(file, async (dataUrl) => {
          thumbImg.src = dataUrl;
          if (statusLbl) statusLbl.textContent = '☁️ Subiendo...';
          const up = await uploadPhotoToCloud(dataUrl, file.name || 'tono.jpg', 'tonos', prevToneUrl, prodId);
          imgInput.value = up.url;
          thumbImg.src = resolveImgPath(up.url);
          if (up.ok) {
            if (statusLbl) statusLbl.textContent = '☁️ Guardada en Drive';
            showToast('☁️ Foto de tono encuadrada (1080×1080) y subida a Drive', 'success');
          } else {
            if (statusLbl) statusLbl.textContent = '💾 Local';
            showToast('⚠️ No se pudo subir a Drive; foto cargada local.', 'info');
          }
        });
        fileInput.value = '';
      });
    }

    if (delBtn) {
      delBtn.addEventListener('click', () => {
        row.remove();
      });
    }

    container.appendChild(row);
  }

  function openNewProduct() {
    populateEditorCategorySelect('Esmaltes Semipermanentes');
    document.getElementById('pe-input-id').value = '';
    document.getElementById('pe-input-name').value = '';
    document.getElementById('pe-input-cat').value = 'Esmaltes Semipermanentes';
    const autoSku = generateUniqueProductSKU('Esmaltes Semipermanentes', state.products);
    document.getElementById('pe-input-sku').value = autoSku;
    document.getElementById('pe-input-price').value = '3.50';
    document.getElementById('pe-input-cost').value = '1.80';
    document.getElementById('pe-input-stock').value = '20';
    document.getElementById('pe-input-desc').value = '';
    document.getElementById('pe-input-img').value = 'logo-yolo.png';
    document.getElementById('pe-img-preview').src = 'logo-yolo.png';
    const upSt = document.getElementById('pe-upload-status');
    if (upSt) upSt.textContent = '';

    document.getElementById('prod-editor-modal-title').textContent = "➕ Añadir Nuevo Insumo (Código Automático)";
    document.getElementById('btn-pe-delete-prod').style.display = 'none';
    editorGalleryUrls = [];
    renderEditorGallery();
    renderEditorTones([]);
    updateEditorBcvPreview();
    document.getElementById('modal-product-editor').style.display = 'flex';
  }

  function compressAndReadImage(file, callback) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (evt) {
      const img = new Image();
      img.onload = function () {
        const canvas = document.createElement('canvas');
        const MAX_DIM = 1080;
        let width = img.width;
        let height = img.height;

        if (width > height) {
          if (width > MAX_DIM) {
            height = Math.round(height * (MAX_DIM / width));
            width = MAX_DIM;
          }
        } else {
          if (height > MAX_DIM) {
            width = Math.round(width * (MAX_DIM / height));
            height = MAX_DIM;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        callback(dataUrl);
      };
      img.src = evt.target.result;
    };
    reader.readAsDataURL(file);
  }

  function quickChangePhoto(prodId) {
    const prod = state.products.find(p => p.id === prodId);
    if (!prod) return;

    const fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.accept = 'image/*';
    fileInput.style.display = 'none';
    document.body.appendChild(fileInput);

    fileInput.onchange = (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) {
        const oldImgUrl = prod.imagenURL || '';
        openPhotoCropperModal(file, async (dataUrl) => {
          prod.imagenURL = dataUrl;
          delete state.selectedColors[prod.id];
          renderProducts();
          showToast(`☁️ Subiendo foto 1080×1080 de "${prod.nombre}"...`, "info");
          const up = await uploadPhotoToCloud(dataUrl, `${prod.sku || prod.id}.jpg`, 'productos', oldImgUrl, prod.id);
          prod.imagenURL = up.url;
          delete state.selectedColors[prod.id];
          saveData();
          renderProducts();
          const saved = await callCloudApi('save_product', prod, 'POST');
          if (up.ok && saved && saved.success) {
            showToast(`☁️ ¡Foto de "${prod.nombre}" encuadrada (1080×1080) y guardada en Drive!`, "success");
          } else {
            const errTxt = (up && up.error) || (saved && saved.error) || 'Permiso de Google Drive pendiente';
            showToast(`❌ No se pudo guardar en la nube: ${errTxt}`, "error");
          }
        });
      }
      if (fileInput.parentNode) document.body.removeChild(fileInput);
    };
    fileInput.click();
  }

  async function deleteProduct(prodId) {
    const prod = state.products.find(p => p.id === prodId);
    if (!prod) return false;
    if (!confirm(`¿Estás segura de eliminar permanentemente "${prod.nombre}" del catálogo y de la nube? (También se eliminarán sus fotos en Google Drive)`)) {
      return false;
    }

    showToast(`☁️ Eliminando "${prod.nombre}" de la nube...`, "info");
    const res = await callCloudApi('delete_product', { id: prodId }, 'POST');
    if (res && res.success) {
      state.products = state.products.filter(p => p.id !== prodId);
      saveData();
      renderCategories();
      renderColorFilterBar();
      renderProducts();
      syncGalleriesFallbackToCloud();
      if (res.data && res.data.deleted === false) {
        await syncCatalogFromCloud();
        showToast(`✅ Catálogo sincronizado con la nube.`, "success");
      } else {
        showToast(`☁️ "${prod.nombre}" y sus fotos eliminados permanentemente de la nube`, "success");
      }
      return true;
    }

    const errMsg = (res && res.error) ? res.error : 'sin conexión';
    showToast(`❌ No se pudo eliminar "${prod.nombre}" en la nube (${errMsg}). Verifica tu internet e intenta de nuevo.`, "error");
    return false;
  }

  async function handleProductEditorSave(e) {
    e.preventDefault();
    const id = document.getElementById('pe-input-id').value;
    const name = document.getElementById('pe-input-name').value.trim();
    const cat = document.getElementById('pe-input-cat').value;
    const sku = document.getElementById('pe-input-sku').value.trim() || generateUniqueProductSKU(cat, state.products);
    const priceRaw = String(document.getElementById('pe-input-price').value || '').replace(',', '.');
    const costRaw = String(document.getElementById('pe-input-cost').value || '0').replace(',', '.');
    const price = parseFloat(priceRaw);
    const cost = parseFloat(costRaw) || 0;
    const stock = parseInt(document.getElementById('pe-input-stock').value || '0', 10) || 0;
    if (!name || isNaN(price)) {
      showToast("⚠️ Ingresa un nombre y precio válidos.", "error");
      return;
    }
    const desc = document.getElementById('pe-input-desc').value.trim();
    const img = document.getElementById('pe-input-img').value.trim() || 'logo-yolo.png';

    // Recopilar tonos y fotos asignadas por cada tono
    const toneRows = document.querySelectorAll('#pe-tones-container .pe-tone-row');
    const collectedTones = [];
    toneRows.forEach(r => {
      const hex = r.querySelector('.pe-tone-color').value;
      const tName = r.querySelector('.pe-tone-name').value.trim();
      const tImg = r.querySelector('.pe-tone-img').value.trim();
      if (tName) {
        collectedTones.push({
          nombre: tName,
          hex: hex,
          imagenURL: tImg || img
        });
      }
    });

    // Galería multi-foto limpia (evitando duplicados con la principal)
    const cleanGallery = (editorGalleryUrls || [])
      .map(u => String(u || '').trim())
      .filter((u, idx, arr) => u && u !== img && arr.indexOf(u) === idx);

    let targetProd = null;
    const isCreatingNew = !id;
    let finalSku = sku;
    if (id) {
      // Editar existente
      const prod = state.products.find(p => p.id === id);
      if (prod) {
        prod.nombre = name;
        prod.categoria = cat;
        prod.sku = finalSku;
        prod.precioUSD = price;
        prod.costoUSD = cost;
        prod.stockActual = stock;
        prod.descripcion = desc;
        prod.imagenURL = img;
        if (collectedTones.length > 0) {
          prod.colores = collectedTones;
        } else {
          delete prod.colores;
        }
        if (cleanGallery.length > 0) {
          prod.galeria = cleanGallery;
        } else {
          delete prod.galeria;
        }
        targetProd = prod;
      }
    } else {
      // Crear nuevo con ID y SKU garantizados irrepetibles (inmune a eliminaciones previas)
      if ((state.products || []).some(p => String(p.sku || '').toUpperCase() === finalSku.toUpperCase())) {
        finalSku = generateUniqueProductSKU(cat, state.products);
      }
      const newId = generateUniqueProductId(state.products);
      const newProd = {
        id: newId,
        sku: finalSku,
        nombre: name,
        categoria: cat,
        descripcion: desc,
        precioUSD: price,
        costoUSD: cost,
        stockActual: stock,
        stockMinimo: 5,
        unidad: "Unidad",
        destacado: "SI",
        activo: "SI",
        imagenURL: img
      };
      if (collectedTones.length > 0) newProd.colores = collectedTones;
      if (cleanGallery.length > 0) newProd.galeria = cleanGallery;
      state.products.unshift(newProd);
      targetProd = newProd;
    }

    if (targetProd && targetProd.id) {
      delete state.selectedColors[targetProd.id];
    }
    saveData();
    refreshCartPricesFromCatalog();
    renderCategories();
    renderColorFilterBar();
    renderProducts();
    updateCartUI();
    document.getElementById('modal-product-editor').style.display = 'none';
    if (cost > price) {
      showToast(`⚠️ Ojo: el Costo Compra ($${cost.toFixed(2)}) es mayor que el Precio Venta Base ($${price.toFixed(2)}).`, "error");
    }
    showToast(`☁️ Guardando "${name}" en la nube...`, "info");

    if (targetProd) {
      syncGalleriesFallbackToCloud();
      const cloudPayload = Object.assign({}, targetProd, { isNew: isCreatingNew });
      const res = await callCloudApi('save_product', cloudPayload, 'POST');
      if (res && res.success && res.data && res.data.product) {
        const idx = state.products.findIndex(p => p.id === targetProd.id);
        if (idx >= 0) {
          const mergedProd = Object.assign({}, res.data.product);
          if ((!mergedProd.galeria || mergedProd.galeria.length === 0) && Array.isArray(targetProd.galeria) && targetProd.galeria.length > 0) {
            mergedProd.galeria = targetProd.galeria.slice();
          }
          state.products[idx] = mergedProd;
        }
        saveData();
        refreshCartPricesFromCatalog();
        renderColorFilterBar();
        renderProducts();
        updateCartUI();
        const savedBase = getPublicPrice(res.data.product.precioUSD);
        showToast(`☁️ ¡"${name}" guardado en la nube! Público: ${formatBsVE(calcPriceBs(savedBase))} (${formatRefUsd(savedBase)})`, "success");
      } else {
        showToast(`💾 Guardado local (${finalSku}). Verifica conexión con Google Sheets.`, "info");
      }
    }
  }

  // ============================================================================
  // BLINDAJE TOTAL DE TIENDA PÚBLICA (v25)
  // Sin atajos ocultos ni pantallas de login accesibles para clientas.
  // El Modo Edición solo se habilita si el propietario ingresó previamente
  // con su PIN individual desde el enlace privado `admin.html`.
  // ============================================================================
  function initAdminSecurityAndShortcuts() {
    const editorBar = document.getElementById('editor-control-bar');
    const urlParams = new URLSearchParams(window.location.search);
    const wantsEditMode = urlParams.get('mode') === 'edit';

    let hasValidHandoff = false;
    let handoffAdminUrl = '';
    let handoffToken = '';
    try {
      const rawHandoff = localStorage.getItem('TY_ADMIN_EDIT_HANDOFF');
      if (rawHandoff) {
        const parsed = JSON.parse(rawHandoff);
        if (parsed && parsed.active && parsed.authToken && String(parsed.authToken).length > 20 && Number(parsed.exp || 0) > Date.now()) {
          hasValidHandoff = true;
          handoffToken = String(parsed.authToken).trim();
          if (parsed.adminUrl && typeof parsed.adminUrl === 'string') {
            handoffAdminUrl = parsed.adminUrl;
          }
        }
        // Consumir y borrar el handoff de localStorage inmediatamente
        localStorage.removeItem('TY_ADMIN_EDIT_HANDOFF');
      }
    } catch (e) {}

    if (hasValidHandoff && handoffToken) {
      try {
        sessionStorage.setItem('TY_ADMIN_AUTH', 'true');
        sessionStorage.setItem(ADMIN_AUTH_TOKEN_KEY, handoffToken);
      } catch (e) {}
    }

    const hasSessionAuth = sessionStorage.getItem('TY_ADMIN_AUTH') === 'true' && getEditorAuthToken().length > 20;

    function unlockAdminFeatures() {
      document.body.classList.add('admin-authorized');
      if (editorBar) editorBar.style.display = 'flex';
      const goAdminBtn = document.getElementById('btn-editor-go-admin');
      if (goAdminBtn && handoffAdminUrl) {
        goAdminBtn.href = handoffAdminUrl;
      }
    }

    if (hasSessionAuth) {
      unlockAdminFeatures();
      // Validar token silenciosamente contra el servidor (si expiró o fue manipulado, cerrar editor)
      callCloudApi('auth_verify', {}, 'POST').catch(() => {});
      if (wantsEditMode) {
        // Limpiar ?mode=edit de la barra de dirección para mantener URL limpia
        try {
          const cleanUrl = window.location.pathname + window.location.hash;
          window.history.replaceState({}, document.title, cleanUrl);
        } catch (e) {}
        setTimeout(() => { if (!state.isEditMode) toggleLiveEditMode(); }, 250);
      }
    } else if (wantsEditMode) {
      // Si alguien externo intenta abrir ?mode=edit sin haberse autenticado en admin.html, ignorar y limpiar URL
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch (e) {}
    }
  }

  // ============================================================================
  // NOTIFICACIONES TOAST
  // ============================================================================
  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-notification-container');
    if (!container) return;

    // Limpiar notificaciones previas para evitar apilamiento molesto
    container.innerHTML = '';

    const toast = document.createElement('div');
    toast.className = `toast-msg ${type}`;
    toast.textContent = message;
    container.appendChild(toast);

    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
      setTimeout(() => toast.remove(), 300);
    }, 2800);
  }

  // ============================================================================
  // EVENT LISTENERS & VINCULACIÓN DE BOTONES
  // ============================================================================
  function setupEventListeners() {
    // 1. Carrito Drawer Abrir/Cerrar
    const openCartBtn = document.getElementById('btn-open-cart');
    const closeCartBtn = document.getElementById('btn-close-cart');
    const cartModal = document.getElementById('cart-drawer-modal');

    if (openCartBtn && cartModal) {
      openCartBtn.addEventListener('click', () => {
        cartModal.style.display = 'flex';
        updateCartUI();
      });
    }

    if (closeCartBtn && cartModal) {
      closeCartBtn.addEventListener('click', () => cartModal.style.display = 'none');
    }

    // 2. Bottom Nav (Móviles)
    const mHome = document.getElementById('btn-m-home');
    const mCat = document.getElementById('btn-m-catalog');
    const mCart = document.getElementById('btn-m-cart');
    const mQuote = document.getElementById('btn-m-quote');
    const mAcc = document.getElementById('btn-m-account');

    if (mHome) {
      mHome.addEventListener('click', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setActiveMNav(mHome);
      });
    }
    if (mCat) {
      mCat.addEventListener('click', () => {
        const sec = document.getElementById('catalog-section-title');
        if (sec) sec.scrollIntoView({ behavior: 'smooth' });
        setActiveMNav(mCat);
      });
    }
    if (mCart) {
      mCart.addEventListener('click', () => {
        if (cartModal) cartModal.style.display = 'flex';
        updateCartUI();
      });
    }
    if (mQuote) {
      mQuote.addEventListener('click', () => {
        generateFormalQuote();
        setActiveMNav(mQuote);
      });
    }
    if (mAcc) {
      mAcc.addEventListener('click', () => {
        openClientAccountModal();
        setActiveMNav(mAcc);
      });
    }

    function setActiveMNav(activeBtn) {
      document.querySelectorAll('.m-nav-item').forEach(b => b.classList.remove('active'));
      activeBtn.classList.add('active');
    }

    // 3. PWA Install & Account Header
    const pwaBtn = document.getElementById('btn-install-pwa');
    if (pwaBtn) pwaBtn.addEventListener('click', handlePwaInstallClick);

    const accBtn = document.getElementById('btn-open-account');
    if (accBtn) accBtn.addEventListener('click', () => openClientAccountModal('login'));

    const autofillBtn = document.getElementById('btn-cart-autofill');
    if (autofillBtn) autofillBtn.addEventListener('click', handleAutofillCart);

    const btnCartQuickLogin = document.getElementById('btn-cart-open-login');
    if (btnCartQuickLogin) {
      btnCartQuickLogin.addEventListener('click', () => openClientAccountModal('login'));
    }

    const tabLoginBtn = document.getElementById('btn-auth-tab-login');
    const tabRegBtn = document.getElementById('btn-auth-tab-register');
    const btnSwitchReg = document.getElementById('btn-switch-to-register');
    if (tabLoginBtn) tabLoginBtn.addEventListener('click', () => switchClientAuthTab('login', false));
    if (tabRegBtn) tabRegBtn.addEventListener('click', () => switchClientAuthTab('register', false));
    if (btnSwitchReg) btnSwitchReg.addEventListener('click', () => switchClientAuthTab('register', false));

    const formClientLogin = document.getElementById('form-client-login');
    if (formClientLogin) formClientLogin.addEventListener('submit', handleClientLoginSubmit);

    // 4. Modo Oscuro
    const btnTheme = document.getElementById('btn-toggle-theme');
    if (btnTheme) {
      btnTheme.addEventListener('click', () => {
        const isDark = document.body.classList.toggle('theme-dark');
        document.documentElement.classList.toggle('theme-dark', isDark);
        localStorage.setItem('TY_THEME', isDark ? 'dark' : 'light');
        showToast(isDark ? "🌙 Modo Oscuro Activado" : "☀️ Modo Claro Activado", "info");
      });
    }
    if (localStorage.getItem('TY_THEME') === 'dark') {
      document.body.classList.add('theme-dark');
      document.documentElement.classList.add('theme-dark');
    }

    // 5. Búsqueda y Ordenamiento
    const searchInput = document.getElementById('global-search-input');
    const clearSearch = document.getElementById('btn-clear-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.searchQuery = e.target.value;
        if (clearSearch) clearSearch.style.display = state.searchQuery ? 'block' : 'none';
        renderProducts();
      });
    }
    if (clearSearch) {
      clearSearch.addEventListener('click', () => {
        searchInput.value = '';
        state.searchQuery = '';
        clearSearch.style.display = 'none';
        renderProducts();
      });
    }

    const sortSelect = document.getElementById('catalog-sort-select');
    if (sortSelect) {
      sortSelect.addEventListener('change', (e) => {
        state.sortCriteria = e.target.value;
        renderProducts();
      });
    }

    // 6. Botones Hero y Carrito
    const heroKits = document.getElementById('btn-hero-explore-kits');
    if (heroKits) {
      heroKits.addEventListener('click', () => {
        state.activeCategory = 'Kits';
        renderCategories();
        renderProducts();
        const sec = document.getElementById('catalog-section-title');
        if (sec) sec.scrollIntoView({ behavior: 'smooth' });
      });
    }

    const heroQuote = document.getElementById('btn-hero-quote-generator');
    if (heroQuote) heroQuote.addEventListener('click', generateFormalQuote);

    const cartQuote = document.getElementById('btn-cart-download-quote');
    if (cartQuote) cartQuote.addEventListener('click', generateFormalQuote);

    const cartClear = document.getElementById('btn-cart-clear');
    if (cartClear) cartClear.addEventListener('click', clearCart);

    // 7. Proceder al Pago & Autenticación
    const proceedPayBtn = document.getElementById('btn-cart-proceed-payment');
    if (proceedPayBtn) proceedPayBtn.addEventListener('click', openPaymentModalFromCart);

    const formAuthPay = document.getElementById('form-auth-payment');
    if (formAuthPay) formAuthPay.addEventListener('submit', handlePaymentAuthSubmit);

    // Cambio dinámico de método de pago en carrito y modal de autenticación
    const cartPaySelect = document.getElementById('cart-payment-method');
    if (cartPaySelect) {
      cartPaySelect.addEventListener('change', () => {
        updateCartUI();
      });
    }

    const payInputMethodSelect = document.getElementById('pay-input-method');
    if (payInputMethodSelect) {
      payInputMethodSelect.addEventListener('change', () => {
        syncPaymentModalWithMethod();
      });
    }

    // (Copiado dinámico de Pago Móvil, Binance Pay y Zelle gestionado en listener unificado abajo)

    // 8. Widget Delivery por Coordenadas / GPS (Estilo Yummy)
    const btnDetectGps = document.getElementById('btn-detect-gps');
    const inputCoords = document.getElementById('cart-delivery-coords');
    const badgeGpsText = document.getElementById('delivery-calc-text');
    const delTypeSelect = document.getElementById('cart-delivery-type');

    function updateDeliveryDistanceCalc() {
      const delType = delTypeSelect ? delTypeSelect.value : 'delivery-maracaibo';
      const gpsBox = document.getElementById('cart-gps-box');
      if (gpsBox) {
        gpsBox.style.display = (delType === 'delivery-maracaibo') ? 'block' : 'none';
      }

      if (delType !== 'delivery-maracaibo') {
        state.deliveryDistanceKm = null;
        updateCartUI();
        return;
      }

      const val = inputCoords ? inputCoords.value.trim() : '';
      const coords = parseCoordinatesString(val);
      const subtotalUSD = state.cart.reduce((s, i) => s + (i.precioUSD * i.quantity), 0);

      if (coords) {
        state.deliveryCoords = `${coords.lat}, ${coords.lng}`;
        const km = calculateDistanceKm(STORE_LOCATION.lat, STORE_LOCATION.lng, coords.lat, coords.lng);
        state.deliveryDistanceKm = km;
        const fee = getDeliveryFeeByKm(km);
        const feeBs = calcPriceBs(fee);

        if (badgeGpsText) {
          badgeGpsText.innerHTML = `🚗 <strong>${km} km</strong> (Ruta vial Maracaibo) — Delivery: <strong>${formatBsVE(feeBs)}</strong> (${formatRefUsd(fee)})`;
        }
      } else if (isShortGoogleMapsUrl(val)) {
        if (badgeGpsText) {
          badgeGpsText.innerHTML = `🛰️ <em>Resolviendo enlace de Google Maps...</em>`;
        }
        resolveShortGoogleMapsUrl(val).then(resCoords => {
          if (resCoords) {
            if (inputCoords) inputCoords.value = `${resCoords.lat.toFixed(5)}, ${resCoords.lng.toFixed(5)}`;
            updateDeliveryDistanceCalc();
          } else if (badgeGpsText) {
            badgeGpsText.innerHTML = `⚠️ Enlace recibido. Para mayor precisión pega las coordenadas o selecciona tu Parroquia en la calculadora.`;
          }
        });
        return;
      } else {
        state.deliveryDistanceKm = null;
        if (badgeGpsText) {
          badgeGpsText.innerHTML = `📍 Ingresa coordenadas o presiona "Usar mi ubicación actual"`;
        }
      }
      updateCartUI();
    }
    window.updateDeliveryDistanceCalc = updateDeliveryDistanceCalc;

    if (delTypeSelect) {
      delTypeSelect.addEventListener('change', updateDeliveryDistanceCalc);
    }

    if (inputCoords) {
      inputCoords.addEventListener('input', updateDeliveryDistanceCalc);
    }

    if (btnDetectGps) {
      btnDetectGps.addEventListener('click', () => {
        if (!navigator.geolocation) {
          alert("Tu navegador no soporta geolocalización. Puedes pegar tus coordenadas o link de Maps.");
          return;
        }
        if (badgeGpsText) badgeGpsText.innerHTML = "📡 Conectando con satélite GPS...";
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            const lat = pos.coords.latitude;
            const lng = pos.coords.longitude;
            if (inputCoords) inputCoords.value = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
            updateDeliveryDistanceCalc();
            showToast(`📍 Ubicación GPS detectada (${state.deliveryDistanceKm} km)`, "success");
          },
          (err) => {
            console.warn("GPS error:", err);
            if (badgeGpsText) badgeGpsText.innerHTML = "⚠️ No pudimos obtener GPS satelital. Pega tu link de Google Maps.";
            showToast("Pega tu enlace de Google Maps o coordenadas.", "info");
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });
    }

    // Subida y compresión de Comprobante / Captura de Pago
    const payVoucherInput = document.getElementById('pay-input-voucher');
    if (payVoucherInput) {
      payVoucherInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        const nameEl = document.getElementById('pay-voucher-filename');
        const previewBox = document.getElementById('pay-voucher-preview-box');
        const previewImg = document.getElementById('pay-voucher-img-preview');
        if (!file) return;

        if (nameEl) nameEl.textContent = file.name;
        compressAndReadImage(file, (dataUrl) => {
          state.tempPaymentVoucher = dataUrl;
          if (previewImg) previewImg.src = dataUrl;
          if (previewBox) previewBox.style.display = 'block';
          showToast("📸 Comprobante adjuntado con éxito", "success");
        });
      });
    }

    // 9. Enviar pedido regular a WhatsApp
    const sendWaBtn = document.getElementById('btn-cart-send-whatsapp');
    if (sendWaBtn) {
      sendWaBtn.addEventListener('click', () => {
        if (state.cart.length === 0) {
          alert("Tu carrito está vacío.");
          return;
        }
        const name = document.getElementById('cart-client-name').value.trim() || 'Cliente';
        const phone = document.getElementById('cart-client-phone').value.trim() || '';
        const salon = document.getElementById('cart-client-salon').value.trim() || '';
        const delType = document.getElementById('cart-delivery-type').value;
        const address = document.getElementById('cart-delivery-address').value.trim() || 'Maracaibo';
        const method = document.getElementById('cart-payment-method').value;
        const notes = document.getElementById('cart-notes').value.trim();
        const coords = document.getElementById('cart-delivery-coords') ? document.getElementById('cart-delivery-coords').value.trim() : '';

        const subtotal = state.cart.reduce((s, i) => s + (i.precioUSD * i.quantity), 0);
        const subtotalBs = calcPriceBs(subtotal);
        
        let deliveryFee = 0;
        let deliveryLabel = '';
        if (delType === 'retiro-personal') {
          deliveryFee = 0;
          deliveryLabel = 'Retiro Personal (Sin Costo)';
        } else if (delType === 'envio-nacional') {
          deliveryFee = 0;
          deliveryLabel = 'Envío Nacional (Cobro en Destino MRW/Tealca/Zoom)';
        } else {
          deliveryFee = getDeliveryFeeByKm(state.deliveryDistanceKm);
          deliveryLabel = `${formatBsVE(calcPriceBs(deliveryFee))} (${formatRefUsd(deliveryFee)} · desde Urb. El Trébol)`;
        }

        const grandTotal = subtotal + deliveryFee;
        const grandTotalBs = calcPriceBs(grandTotal);

        const text =
          `✨ *TIENDAS YOLO® — NUEVO PEDIDO DE INSUMOS* ✨
━━━━━━━━━━━━━━━━━━━━
👤 *Cliente:* ${stripSheetApostrophe(name)}
📞 *Teléfono:* ${cleanPhoneDisplay(phone)}
${salon ? `🏢 *Estudio / Empresa:* ${stripSheetApostrophe(salon)}\n` : ''}📍 *Entrega:* ${stripSheetApostrophe(address)} (${delType})
${state.deliveryDistanceKm ? `🛵 *Distancia GPS:* ${state.deliveryDistanceKm} km desde Urb. El Trébol\n` : ''}${coords ? `🗺️ *Ubicación Maps:* https://maps.google.com/?q=${coords.replace(/\s+/g, '')}\n` : ''}💳 *Método de Pago:* ${method}
━━━━━━━━━━━━━━━━━━━━
📦 *INSUMOS SOLICITADOS:*
${state.cart.map(i => {
  const lineUsd = i.precioUSD * i.quantity;
  return `• ${i.quantity}x ${i.nombre} (${formatBsVE(calcPriceBs(lineUsd))} · ${formatRefUsd(lineUsd)})`;
}).join('\n')}
━━━━━━━━━━━━━━━━━━━━
💵 *Subtotal:* ${formatBsVE(subtotalBs)} (${formatRefUsd(subtotal)})
🚚 *Delivery:* ${deliveryLabel}
💎 *TOTAL A PAGAR:* ${formatBsVE(grandTotalBs)} (${formatRefUsd(grandTotal)})
${notes ? `📝 *Detalles:* ${notes}\n` : ''}━━━━━━━━━━━━━━━━━━━━
✨ _¡Gracias por preferir a Tiendas Yolo®!_`;

        window.open(`https://wa.me/584146553430?text=${encodeURIComponent(text)}`, '_blank');
      });
    }

    // 10. Impresión & Envío de Cotización Formal
    const printQuoteBtn = document.getElementById('btn-print-quote');
    if (printQuoteBtn) printQuoteBtn.addEventListener('click', () => window.print());

    const quoteWaBtn = document.getElementById('btn-quote-send-wa');
    if (quoteWaBtn) {
      quoteWaBtn.addEventListener('click', () => {
        const id = document.getElementById('print-quote-id').textContent;
        const client = document.getElementById('print-client-name').textContent;
        const total = document.getElementById('print-quote-grand-usd').textContent;
        const totalBs = document.getElementById('print-quote-grand-bs').textContent;
        const text = `✨ *TIENDAS YOLO® — COTIZACIÓN FORMAL*\n📄 *ID:* ${id}\n👤 *Para:* ${client}\n💎 *TOTAL:* ${totalBs} (${total})\n_Validez: 7 días continuos. Delivery en Maracaibo según dirección de entrega._`;
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
      });
    }

    // 11. Impresión de Mini Nota de Entrega (Aislada en 1 sola página térmica)
    const printTicketBtn = document.getElementById('btn-print-delivery-note');
    if (printTicketBtn) {
      printTicketBtn.addEventListener('click', () => {
        document.body.classList.add('printing-delivery-note');
        window.print();
        setTimeout(() => document.body.classList.remove('printing-delivery-note'), 600);
      });
    }

    // 11. Formulario Perfil Clienta Frecuente & Auto-formato de C.I. (V-) e Instagram (@)
    setupClientFormAutoFormatters();

    const formAccount = document.getElementById('form-account-profile');
    if (formAccount) formAccount.addEventListener('submit', handleProfileSubmit);

    const btnEditProf = document.getElementById('btn-edit-profile');
    if (btnEditProf) {
      btnEditProf.addEventListener('click', () => {
        document.getElementById('account-view-form').style.display = 'block';
        document.getElementById('account-view-profile').style.display = 'none';
        switchClientAuthTab('register', true);
        if (state.clientProfile) {
          document.getElementById('acc-input-name').value = state.clientProfile.name || '';
          document.getElementById('acc-input-phone').value = state.clientProfile.phone || '';
          document.getElementById('acc-input-doc').value = formatCedulaValue(state.clientProfile.doc || '');
          document.getElementById('acc-input-salon').value = state.clientProfile.salon || '';
          document.getElementById('acc-input-instagram').value = formatInstagramValue(state.clientProfile.instagram || '');
          document.getElementById('acc-input-address').value = state.clientProfile.address || '';
          if (document.getElementById('acc-input-gps')) {
            document.getElementById('acc-input-gps').value = state.clientProfile.gpsCoords || '';
          }
          const statusGps = document.getElementById('acc-gps-status');
          if (statusGps) statusGps.textContent = state.clientProfile.gpsCoords ? "✅ Fijado" : "Sin fijar";
        }
      });
    }

    const btnAccDetectGps = document.getElementById('btn-acc-detect-gps');
    if (btnAccDetectGps) {
      btnAccDetectGps.addEventListener('click', () => {
        if (!navigator.geolocation) {
          showToast("Tu navegador no soporta geolocalización directa.", "warning");
          return;
        }
        btnAccDetectGps.textContent = "📡 Localizando...";
        navigator.geolocation.getCurrentPosition(
          pos => {
            const coords = `${pos.coords.latitude.toFixed(6)}, ${pos.coords.longitude.toFixed(6)}`;
            const inputGps = document.getElementById('acc-input-gps');
            if (inputGps) inputGps.value = coords;
            const statusGps = document.getElementById('acc-gps-status');
            if (statusGps) statusGps.textContent = "✅ Fijado";
            btnAccDetectGps.textContent = "📡 Fijar GPS Actual";
            showToast("📍 Ubicación GPS guardada con éxito", "success");
          },
          err => {
            btnAccDetectGps.textContent = "📡 Fijar GPS Actual";
            showToast("No se pudo obtener GPS automáticamente. Puedes pegar tus coordenadas o link de Maps.", "warning");
          },
          { enableHighAccuracy: true, timeout: 8000 }
        );
      });
    }

    const btnLogout = document.getElementById('btn-logout-account');
    if (btnLogout) {
      btnLogout.addEventListener('click', async () => {
        if (confirm("¿Cerrar sesión de tu perfil en este dispositivo?")) {
          await clearClientSessionDurable();
          updateClientStatusBadge();
          openClientAccountModal('login');
          showToast("Sesión cerrada correctamente.", "info");
        }
      });
    }

    // 12. Modo Editor: Toolbar y Guardar Cambios
    const toggleEditorBtn = document.getElementById('btn-toggle-editor');
    if (toggleEditorBtn) toggleEditorBtn.addEventListener('click', toggleLiveEditMode);

    const btnAddProd = document.getElementById('btn-editor-add-product');
    if (btnAddProd) btnAddProd.addEventListener('click', openNewProduct);

    const btnSaveAll = document.getElementById('btn-editor-save-all');
    if (btnSaveAll) btnSaveAll.addEventListener('click', saveEditsToStorage);

    const btnExitEditor = document.getElementById('btn-editor-exit');
    if (btnExitEditor) {
      btnExitEditor.addEventListener('click', () => {
        if (state.isEditMode) toggleLiveEditMode();
        document.getElementById('editor-control-bar').style.display = 'none';
        document.body.classList.remove('admin-authorized');
        clearEditorAuthSession();
      });
    }

    const formProdEditor = document.getElementById('form-product-editor');
    if (formProdEditor) formProdEditor.addEventListener('submit', handleProductEditorSave);

    const peImgInput = document.getElementById('pe-input-img');
    if (peImgInput) {
      peImgInput.addEventListener('input', (e) => {
        const preview = document.getElementById('pe-img-preview');
        if (preview) preview.src = resolveImgPath(e.target.value.trim() || 'logo-yolo.png');
      });
    }

    const peDeleteBtn = document.getElementById('btn-pe-delete-prod');
    if (peDeleteBtn) {
      peDeleteBtn.addEventListener('click', async () => {
        const id = document.getElementById('pe-input-id').value;
        if (!id) return;
        const prevTxt = peDeleteBtn.innerHTML;
        peDeleteBtn.disabled = true;
        peDeleteBtn.textContent = '⏳ Eliminando...';
        try {
          const deleted = await deleteProduct(id);
          if (deleted) {
            document.getElementById('modal-product-editor').style.display = 'none';
          }
        } finally {
          peDeleteBtn.disabled = false;
          peDeleteBtn.innerHTML = prevTxt;
        }
      });
    }

    const peCatSelect = document.getElementById('pe-input-cat');
    if (peCatSelect) {
      peCatSelect.addEventListener('change', (e) => {
        const id = document.getElementById('pe-input-id').value;
        if (!id) {
          document.getElementById('pe-input-sku').value = generateUniqueProductSKU(e.target.value);
        }
      });
    }

    const btnPeAddCat = document.getElementById('btn-pe-add-category');
    if (btnPeAddCat) {
      btnPeAddCat.addEventListener('click', async () => {
        const typed = prompt('🏷️ Nombre del nuevo rubro / categoría (ej: Maquillaje, Skincare):');
        if (!typed) return;
        const added = await addCustomCategoryFromWebEditor(typed);
        if (added && peCatSelect) {
          peCatSelect.value = added;
          const id = document.getElementById('pe-input-id') ? document.getElementById('pe-input-id').value : '';
          if (!id) {
            document.getElementById('pe-input-sku').value = generateUniqueProductSKU(added);
          }
        }
      });
    }

    const helpBtn = document.getElementById('btn-open-help');
    if (helpBtn) helpBtn.addEventListener('click', openLearningGuideModal);

    const helpBannerBtn = document.getElementById('btn-help-guide-banner');
    if (helpBannerBtn) helpBannerBtn.addEventListener('click', openLearningGuideModal);

    const peFileInput = document.getElementById('pe-file-upload-input');
    if (peFileInput) {
      peFileInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) {
          const inputImg = document.getElementById('pe-input-img');
          const previewImg = document.getElementById('pe-img-preview');
          const statusEl = document.getElementById('pe-upload-status');
          const oldUrl = inputImg ? inputImg.value.trim() : '';
          const prodId = document.getElementById('pe-input-id') ? document.getElementById('pe-input-id').value : '';
          openPhotoCropperModal(file, async (dataUrl) => {
            if (previewImg) previewImg.src = dataUrl;
            if (statusEl) statusEl.textContent = '☁️ Subiendo a Drive...';
            const up = await uploadPhotoToCloud(dataUrl, file.name || 'insumo.jpg', 'productos', oldUrl, prodId);
            if (inputImg) inputImg.value = up.url;
            if (previewImg) previewImg.src = resolveImgPath(up.url);
            if (up.ok) {
              if (statusEl) statusEl.textContent = '✅ Foto 1080×1080 en Drive';
              showToast("☁️ Foto 1080×1080 subida a Drive. Presiona 'Guardar en Catálogo'.", "success");
            } else {
              if (statusEl) statusEl.textContent = '⚠️ Solo local';
              showToast(`❌ Error subiendo foto a Drive: ${up.error || 'autoriza Google Drive en Apps Script'}`, "error");
            }
          });
          peFileInput.value = '';
        }
      });
    }

    const peGalleryInput = document.getElementById('pe-gallery-upload-input');
    if (peGalleryInput) {
      peGalleryInput.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        const prodId = document.getElementById('pe-input-id') ? document.getElementById('pe-input-id').value : '';
        openPhotoCropperModal(file, async (dataUrl) => {
          showToast('☁️ Subiendo foto adicional 1080×1080 a Drive...', 'info');
          const up = await uploadPhotoToCloud(dataUrl, `gal_${file.name || 'foto.jpg'}`, 'productos', '', prodId);
          editorGalleryUrls.push(up.url);
          renderEditorGallery();
          if (up.ok) {
            showToast('☁️ Foto agregada a la galería. Presiona "Guardar en Catálogo".', 'success');
          } else {
            showToast('💾 Foto agregada localmente a la galería.', 'info');
          }
        });
        peGalleryInput.value = '';
      });
    }

    // 13. Tasa pública retirada en v36 (precios en Bs. con Tasa Tienda + Ref. USD)

    // 14. Modales: Cerrar al hacer clic en [data-close-modal]
    document.querySelectorAll('[data-close-modal]').forEach(btn => {
      btn.addEventListener('click', () => {
        const m = document.getElementById(btn.dataset.closeModal);
        if (m) m.style.display = 'none';
      });
    });

    // =========================================================================
    // 15. CALCULADORA DE DELIVERY GPS & BOTONES DE COTIZACIÓN
    // =========================================================================
    const btnHeroGps = document.getElementById('btn-hero-calc-gps');
    if (btnHeroGps) btnHeroGps.addEventListener('click', openGpsCalculatorModal);

    const btnHubGps = document.getElementById('btn-open-gps-delivery-hub');
    if (btnHubGps) btnHubGps.addEventListener('click', openGpsCalculatorModal);

    const btnTriggerGps = document.getElementById('btn-trigger-gps-detect');
    if (btnTriggerGps) btnTriggerGps.addEventListener('click', detectUserDeviceGps);

    const selectZone = document.getElementById('select-maracaibo-zone');
    if (selectZone) {
      selectZone.addEventListener('change', (e) => {
        const opt = e.target.selectedOptions[0];
        if (opt && opt.value) {
          const parts = opt.value.split(',');
          const lat = parseFloat(parts[0]);
          const lng = parseFloat(parts[1]);
          const km = parseFloat(opt.dataset.km || calculateDistanceKm(STORE_LOCATION.lat, STORE_LOCATION.lng, lat, lng));
          state.deliveryCoords = `${lat}, ${lng}`;
          updateGpsCalculationDisplay(km, opt.dataset.name || opt.text);
        }
      });
    }

    const inputCustomGps = document.getElementById('input-custom-gps-link');
    let gpsInputDebounceTimer = null;
    if (inputCustomGps) {
      inputCustomGps.addEventListener('input', (e) => {
        clearTimeout(gpsInputDebounceTimer);
        const val = e.target.value.trim();
        const helperEl = document.getElementById('gps-link-helper-msg');

        if (!val) {
          if (helperEl) helperEl.style.display = 'none';
          resetGpsCalculationDisplay();
          return;
        }

        const parsed = parseCoordinatesString(val);
        if (parsed) {
          const km = calculateDistanceKm(STORE_LOCATION.lat, STORE_LOCATION.lng, parsed.lat, parsed.lng);
          state.deliveryCoords = `${parsed.lat}, ${parsed.lng}`;
          updateGpsCalculationDisplay(km, `Coordenadas: ${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)}`);
          if (helperEl) {
            helperEl.style.display = 'block';
            helperEl.style.color = '#10b981';
            helperEl.textContent = `✅ Coordenadas válidas detectadas (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)})`;
          }
          return;
        }

        // Si es enlace corto de Google Maps (maps.app.goo.gl o goo.gl/maps)
        if (isShortGoogleMapsUrl(val)) {
          if (helperEl) {
            helperEl.style.display = 'block';
            helperEl.style.color = 'var(--ty-primary)';
            helperEl.innerHTML = `🛰️ <em>Resolviendo enlace de Google Maps con satélite...</em>`;
          }
          const lblZone = document.getElementById('gps-zone-label');
          if (lblZone) lblZone.textContent = '📍 Ubicación: Resolviendo enlace de Maps...';

          gpsInputDebounceTimer = setTimeout(() => {
            if (inputCustomGps.value.trim() !== val) return;
            resolveShortGoogleMapsUrl(val).then((resolvedCoords) => {
              if (inputCustomGps.value.trim() !== val) return;
              if (resolvedCoords) {
                const km = calculateDistanceKm(STORE_LOCATION.lat, STORE_LOCATION.lng, resolvedCoords.lat, resolvedCoords.lng);
                state.deliveryCoords = `${resolvedCoords.lat}, ${resolvedCoords.lng}`;
                updateGpsCalculationDisplay(km, `Maps: ${resolvedCoords.lat.toFixed(4)}, ${resolvedCoords.lng.toFixed(4)}`);
                if (helperEl) {
                  helperEl.style.display = 'block';
                  helperEl.style.color = '#10b981';
                  helperEl.textContent = `✅ Ubicación extraída de Maps con éxito (${km.toFixed(1)} km)`;
                }
                showToast("📍 Ubicación extraída de Google Maps con éxito", "success");
              } else {
                if (helperEl) {
                  helperEl.style.display = 'block';
                  helperEl.style.color = '#d97706';
                  const safeMapsHref = /^https:\/\//i.test(val) ? escapeHtmlInline(val) : '';
                  helperEl.innerHTML = safeMapsHref
                    ? `⚠️ <strong>Enlace detectado:</strong> Si no se resuelve automáticamente, <a href="${safeMapsHref}" target="_blank" rel="noopener noreferrer" style="color:var(--ty-primary); font-weight:700; text-decoration:underline;">ábrelo en Maps</a> para copiar las coordenadas numéricas (ej: <code>10.5298, -71.6836</code>) o selecciona tu Parroquia arriba.`
                    : `⚠️ <strong>Enlace detectado:</strong> Copia las coordenadas numéricas desde Google Maps (ej: <code>10.5298, -71.6836</code>) o selecciona tu Parroquia arriba.`;
                }
                const lblZone = document.getElementById('gps-zone-label');
                if (lblZone) lblZone.textContent = '📍 Ubicación: Selecciona tu zona arriba o ingresa coordenadas directas';
              }
            });
          }, 250);
          return;
        }

        if (helperEl && val.length > 5) {
          helperEl.style.display = 'block';
          helperEl.style.color = 'var(--text-muted)';
          helperEl.innerHTML = `💡 Pega coordenadas (ej: <code>10.6054, -71.6592</code>) o selecciona tu Parroquia arriba.`;
        }
      });
    }

    const btnApplyGps = document.getElementById('btn-apply-gps-to-cart');
    if (btnApplyGps) btnApplyGps.addEventListener('click', applyGpsLocationToCart);

    // Botones de Cotización Formal
    const btnHeroQuote = document.getElementById('btn-hero-quote-generator');
    if (btnHeroQuote) btnHeroQuote.addEventListener('click', generateFormalQuote);

    const btnHeroKits = document.getElementById('btn-hero-explore-kits');
    if (btnHeroKits) {
      btnHeroKits.addEventListener('click', () => {
        state.activeCategory = 'Kits';
        renderCategories();
        renderProducts();
        const grid = document.getElementById('products-grid-container');
        if (grid) grid.scrollIntoView({ behavior: 'smooth' });
      });
    }

    // Copiar datos de pago con un clic (lee valores sincronizados en la nube v38.3)
    const btnCopyPm = document.getElementById('btn-copy-pm');
    if (btnCopyPm) {
      btnCopyPm.addEventListener('click', () => {
        const bank = document.getElementById('copy-pm-bank-name') ? document.getElementById('copy-pm-bank-name').textContent.trim() : 'Banesco (0134)';
        const phone = document.getElementById('copy-pm-phone') ? document.getElementById('copy-pm-phone').textContent.trim() : '04146553430';
        const id = document.getElementById('copy-pm-id') ? document.getElementById('copy-pm-id').textContent.trim() : 'V-28123456';
        const bs = document.getElementById('copy-pm-bs') ? document.getElementById('copy-pm-bs').textContent.trim() : '';
        const copyText = `Pago Móvil Tiendas Yolo:\nBanco: ${bank}\nTeléfono: ${phone}\nCédula / RIF: ${id}\nMonto: ${bs}`;
        if (navigator.clipboard) {
          navigator.clipboard.writeText(copyText).then(() => {
            showToast("📋 ¡Datos de Pago Móvil copiados!", "success");
          });
        }
      });
    }

    const btnCopyBinance = document.getElementById('btn-copy-binance');
    if (btnCopyBinance) {
      btnCopyBinance.addEventListener('click', () => {
        const binanceId = document.getElementById('copy-binance-id') ? document.getElementById('copy-binance-id').textContent.trim() : '829140291';
        if (navigator.clipboard) {
          navigator.clipboard.writeText(binanceId).then(() => {
            showToast(`🟡 Pay ID de Binance copiado: ${binanceId}`, "success");
          });
        }
      });
    }

    const btnCopyZelle = document.getElementById('btn-copy-zelle');
    if (btnCopyZelle) {
      btnCopyZelle.addEventListener('click', () => {
        const zelle = document.getElementById('copy-zelle-email') ? document.getElementById('copy-zelle-email').textContent.trim() : '';
        if (zelle && navigator.clipboard) {
          navigator.clipboard.writeText(zelle).then(() => {
            showToast("📋 ¡Datos de Zelle copiados!", "success");
          });
        }
      });
    }

    // 16. InsuShop Nav Tabs (Catálogo / Sobre Nosotros)
    const tabCatalog = document.getElementById('tab-nav-catalog');
    const tabAbout = document.getElementById('tab-nav-about');
    const aboutSection = document.getElementById('section-sobre-nosotros');
    const catalogHeader = document.querySelector('.catalog-header-row');

    if (tabCatalog) {
      tabCatalog.addEventListener('click', () => {
        if (tabAbout) tabAbout.classList.remove('active');
        tabCatalog.classList.add('active');
        if (catalogHeader) {
          catalogHeader.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    if (tabAbout) {
      tabAbout.addEventListener('click', () => {
        if (tabCatalog) tabCatalog.classList.remove('active');
        tabAbout.classList.add('active');
        if (aboutSection) {
          aboutSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }

    // 17. Acordeón de Preguntas Frecuentes (FAQ InsuShop Style)
    document.querySelectorAll('.faq-accordion-header').forEach(header => {
      header.addEventListener('click', () => {
        const item = header.closest('.faq-accordion-item');
        if (item) {
          const isOpen = item.classList.contains('open');
          document.querySelectorAll('.faq-accordion-item').forEach(it => it.classList.remove('open'));
          if (!isOpen) {
            item.classList.add('open');
          }
        }
      });
    });

    // 18. Iniciar Atajos y Seguridad
    initAdminSecurityAndShortcuts();
  }

  function openLearningGuideModal() {
    const modal = document.getElementById('modal-learning-guide');
    if (modal) modal.style.display = 'flex';
  }

  // ============================================================================
  // CALCULADORA DE DELIVERY GPS MARACAIBO (MODAL INTERACTIVO)
  // ============================================================================
  function resetGpsCalculationDisplay() {
    state.deliveryDistanceKm = null;
    const lblZone = document.getElementById('gps-zone-label');
    const lblDist = document.getElementById('gps-dist-km');
    const lblCostUSD = document.getElementById('gps-cost-usd');
    const lblCostBs = document.getElementById('gps-cost-bs');

    if (lblZone) lblZone.textContent = '📍 Ubicación: Selecciona una zona o ingresa tu enlace GPS';
    if (lblDist) lblDist.textContent = '-- km';
    if (lblCostBs) {
      lblCostBs.textContent = 'Bs. 0,00';
      lblCostBs.style.color = 'var(--text-muted)';
    }
    if (lblCostUSD) lblCostUSD.textContent = 'Ref. $0.00';
  }

  function openGpsCalculatorModal() {
    const modal = document.getElementById('modal-gps-calculator');
    if (!modal) return;

    const helperEl = document.getElementById('gps-link-helper-msg');
    if (helperEl) helperEl.style.display = 'none';

    if (state.deliveryDistanceKm) {
      updateGpsCalculationDisplay(state.deliveryDistanceKm, state.deliveryCoords ? `Coordenadas: ${state.deliveryCoords}` : 'Ubicación seleccionada');
    } else {
      resetGpsCalculationDisplay();
    }

    modal.style.display = 'flex';
  }

  function updateGpsCalculationDisplay(km, zoneName = 'Ubicación seleccionada') {
    state.deliveryDistanceKm = parseFloat(km.toFixed(1));
    const feeUSD = getDeliveryFeeByKm(km);
    const feeBs = calcPriceBs(feeUSD);

    const lblZone = document.getElementById('gps-zone-label');
    const lblDist = document.getElementById('gps-dist-km');
    const lblCostUSD = document.getElementById('gps-cost-usd');
    const lblCostBs = document.getElementById('gps-cost-bs');

    if (lblZone) lblZone.textContent = `📍 Ubicación: ${zoneName}`;
    if (lblDist) lblDist.textContent = `${km.toFixed(1)} km (Ruta)`;

    if (lblCostBs) {
      lblCostBs.textContent = formatBsVE(feeBs);
      lblCostBs.style.color = "var(--ty-primary)";
    }
    if (lblCostUSD) {
      lblCostUSD.textContent = formatRefUsd(feeUSD);
    }
  }

  function detectUserDeviceGps() {
    const btn = document.getElementById('btn-trigger-gps-detect');
    if (!navigator.geolocation) {
      showToast("Tu navegador no soporta GPS directo. Por favor selecciona tu zona en el menú.", "error");
      return;
    }

    if (btn) {
      btn.innerHTML = "🛰️ Buscando satélites GPS...";
      btn.disabled = true;
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const userLat = pos.coords.latitude;
        const userLng = pos.coords.longitude;
        state.deliveryCoords = `${userLat.toFixed(5)}, ${userLng.toFixed(5)}`;
        const km = calculateDistanceKm(STORE_LOCATION.lat, STORE_LOCATION.lng, userLat, userLng);
        updateGpsCalculationDisplay(km, "Mi Ubicación GPS Actual");

        const customInput = document.getElementById('input-custom-gps-link');
        if (customInput) customInput.value = `${userLat.toFixed(5)}, ${userLng.toFixed(5)}`;

        if (btn) {
          btn.innerHTML = "✅ Ubicación GPS Detectada";
          btn.disabled = false;
        }
        showToast(`📍 GPS detectado: ${km.toFixed(1)} km desde Tiendas Yolo`, "success");
      },
      (err) => {
        if (btn) {
          btn.innerHTML = "🛰️ Detectar mi Ubicación GPS Actual";
          btn.disabled = false;
        }
        console.warn("GPS error:", err.message);
        showToast("No se pudo obtener GPS satelital. Selecciona tu zona en el menú desplegable.", "info");
      },
      { timeout: 9000, enableHighAccuracy: true }
    );
  }

  function applyGpsLocationToCart() {
    if (!state.deliveryDistanceKm) {
      showToast("⚠️ Por favor selecciona una zona en Maracaibo o pega tus coordenadas GPS.", "warning");
      return;
    }
    const zoneSelect = document.getElementById('select-maracaibo-zone');
    let zoneTitle = 'Maracaibo';
    if (zoneSelect && zoneSelect.selectedOptions[0] && zoneSelect.value) {
      zoneTitle = zoneSelect.selectedOptions[0].dataset.name || zoneSelect.selectedOptions[0].text;
    }
    const dirInput = document.getElementById('cart-delivery-address');
    if (dirInput) {
      dirInput.value = `${zoneTitle} (GPS: ${state.deliveryDistanceKm} km)`;
    }
    const coordsInput = document.getElementById('cart-delivery-coords');
    if (coordsInput && state.deliveryCoords) {
      coordsInput.value = state.deliveryCoords;
    }

    updateCartUI();
    const modal = document.getElementById('modal-gps-calculator');
    if (modal) modal.style.display = 'none';
    showToast(`✅ Ubicación (${state.deliveryDistanceKm} km) aplicada al pedido.`, "success");
  }

  function applyTopAnnouncementToDOM(text) {
    const clean = sanitizeLandingPlainText(text || '').slice(0, 140);
    if (!clean) return;
    const el = document.getElementById('top-delivery-badge');
    if (el) el.textContent = clean;
  }

  function applyPaymentSettingsToDOM(overridePm = null) {
    try {
      const stored = JSON.parse(localStorage.getItem('ty_payment_settings') || '{}');
      const pmSettings = overridePm || (state.config && state.config.paymentSettings) || stored || {};
      const bankTitleEl = document.getElementById('copy-pm-bank-title');
      const bankNameEl = document.getElementById('copy-pm-bank-name');
      const pmPhoneEl = document.getElementById('copy-pm-phone');
      const pmIdEl = document.getElementById('copy-pm-id');
      const binanceIdEl = document.getElementById('copy-binance-id');
      const binanceEmailEl = document.getElementById('copy-binance-email');
      const zelleCardEl = document.getElementById('bank-card-zelle');
      const zelleEmailEl = document.getElementById('copy-zelle-email');
      const cashNotesEl = document.getElementById('copy-cash-notes');

      if (pmSettings.pmBank) {
        if (bankNameEl) bankNameEl.textContent = pmSettings.pmBank;
        if (bankTitleEl) bankTitleEl.textContent = `📲 PAGO MÓVIL ${String(pmSettings.pmBank).toUpperCase()}`;
      }
      if (pmPhoneEl && pmSettings.pmPhone) pmPhoneEl.textContent = pmSettings.pmPhone;
      if (pmIdEl && pmSettings.pmId) pmIdEl.textContent = pmSettings.pmId;
      if (binanceIdEl && pmSettings.binanceId) binanceIdEl.textContent = pmSettings.binanceId;
      if (binanceEmailEl && pmSettings.binanceEmail) binanceEmailEl.textContent = pmSettings.binanceEmail;
      if (cashNotesEl && pmSettings.cashNotes) cashNotesEl.textContent = pmSettings.cashNotes;
      if (zelleCardEl && zelleEmailEl) {
        const zVal = String(pmSettings.zelleEmail || '').trim();
        if (zVal) {
          zelleEmailEl.textContent = zVal;
          zelleCardEl.style.display = 'block';
        } else {
          zelleCardEl.style.display = 'none';
        }
      }
    } catch (e) {}
  }

  // Cargar anuncio superior y cuentas bancarias oficiales sincronizadas desde la nube (v38.3)
  function loadBannerSettings() {
    try {
      const bSettings = JSON.parse(localStorage.getItem('ty_banner_settings') || '{}');
      const ann = (state.config && state.config.topAnnouncement) || bSettings.topAnnouncement;
      if (ann) applyTopAnnouncementToDOM(ann);
      applyPaymentSettingsToDOM();
    } catch(e) {}
  }

  // Verificador de forzado de actualización y limpieza de caché PWA
  function checkForForcedCacheUpdate() {
    const forcedVer = localStorage.getItem('ty_system_version');
    const localVer = sessionStorage.getItem('ty_system_version_loaded');
    if (forcedVer && localVer && forcedVer !== localVer) {
      sessionStorage.setItem('ty_system_version_loaded', forcedVer);
      if ('caches' in window) {
        caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k)))).then(() => {
          window.location.reload(true);
        });
      }
    } else if (forcedVer) {
      sessionStorage.setItem('ty_system_version_loaded', forcedVer);
    }
  }

  // ============================================================================
  // EXPOSICIÓN GLOBAL PARA BOTONES EN EL DOM
  // ============================================================================
  window.YoloApp = {
    selectProductColor: function(prodId, colorIdx, e) {
      if (e) e.stopPropagation();
      const card = document.querySelector(`.product-card[data-product-id="${prodId}"]`);
      const prod = state.products.find(p => p.id === prodId);

      // Si el usuario vuelve a tocar el mismo tono ya activo en la tarjeta, regresar a la Foto Principal
      if (e && state.selectedColors[prodId] === colorIdx) {
        delete state.selectedColors[prodId];
        if (card && prod) {
          const img = card.querySelector('.product-img');
          if (img) {
            img.style.opacity = '0.4';
            img.style.transition = 'opacity 0.22s cubic-bezier(0.16, 1, 0.3, 1)';
            setTimeout(() => {
              img.src = resolveImgPath(getDefaultProductCoverUrl(prod));
              img.style.opacity = '1';
            }, 110);
          }
          const swatchLabel = card.querySelector('.swatch-label');
          if (swatchLabel && Array.isArray(prod.colores)) {
            const cnt = prod.colores.length;
            swatchLabel.innerHTML = `Tonos: <strong>${cnt} ${cnt === 1 ? 'disponible' : 'disponibles'}</strong>`;
          }
          card.querySelectorAll('.swatch-dot').forEach(s => s.classList.remove('active'));
          return;
        }
        renderProducts();
        return;
      }

      state.selectedColors[prodId] = colorIdx;
      
      if (card && prod && prod.colores && prod.colores[colorIdx]) {
        const col = prod.colores[colorIdx];
        const img = card.querySelector('.product-img');
        const targetImg = col.imagenURL || getDefaultProductCoverUrl(prod);
        if (img && targetImg) {
          img.style.opacity = '0.4';
          img.style.transition = 'opacity 0.22s cubic-bezier(0.16, 1, 0.3, 1)';
          setTimeout(() => {
            img.src = resolveImgPath(targetImg);
            img.style.opacity = '1';
          }, 110);
        }
        const swatchLabel = card.querySelector('.swatch-label');
        if (swatchLabel) {
          swatchLabel.innerHTML = `Tono: <strong>${escapeHtmlInline(col.nombre)}</strong>`;
        }
        
        const swatches = card.querySelectorAll('.swatch-dot');
        swatches.forEach((s, idx) => {
          if (idx === colorIdx) s.classList.add('active');
          else s.classList.remove('active');
        });
        return;
      }
      renderProducts();
    },
    adjustCardQty,
    addToCart,
    updateCartItemQty,
    removeCartItem,
    openEditProduct,
    openProductLightbox,
    quickChangePhoto,
    deleteProduct,
    toggleLiveEditMode,
    openNewProduct,
    saveEditsToStorage,
    openLearningGuideModal,
    openGpsCalculatorModal,
    generateFormalQuote,
    viewPastTicket: function (orderId) {
      const order = state.orders.find(o => o.id === orderId);
      if (order) {
        document.getElementById('modal-client-account').style.display = 'none';
        renderDeliveryNote(order);
      }
    }
  };

  // ============================================================================
  // ARRANQUE DE LA APLICACIÓN
  // ============================================================================
  document.addEventListener('DOMContentLoaded', () => {
    loadData();
    renderCategories();
    renderColorFilterBar();
    renderProducts();
    updateCartUI();
    setupEventListeners();
    initProductLightboxControls();
    initPhotoCropperControls();
    loadBannerSettings();
    loadEditsFromStorage();
    checkForForcedCacheUpdate();
    initPwaSupport();
    restoreClientSessionFromDurableStorage();
    if (typeof window.__tyDismissSplash === 'function') {
      const isEditLaunch = new URLSearchParams(window.location.search).get('mode') === 'edit';
      window.__tyDismissSplash(isEditLaunch);
    }
    console.log("🌸 Tiendas Yolo® Tienda PWA Iniciada con Éxito.");
  });

})();
