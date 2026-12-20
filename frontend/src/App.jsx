import React, { useState, useEffect, useRef } from 'react';
import { translations } from './translations';
import { checkoutApi } from './api';
import { guestToken } from './api/http';
import { toNumber } from './api/mappers';
import { useAuth } from './hooks/useAuth';
import { useCart } from './hooks/useCart';
import { useWishlist } from './hooks/useWishlist';
import { useCatalog, useCategories, useCategoryPreview } from './hooks/useCatalog';

// Same rule as the API (backend/app/schemas/auth.py): digits, spaces, ( ) - and an optional leading +.
const PHONE_RE = /^\+?[0-9 ()-]{6,20}$/;
const passwordMeetsPolicy = (pw) =>
  pw.length >= 10 && new TextEncoder().encode(pw).length <= 72 && /\p{L}/u.test(pw) && /\p{N}/u.test(pw);
const YEREVAN_RE = /^(Երևան|Yerevan|Ереван)/i;
// The map picker produces one free-text address; the API wants a city next to it.
const cityFromAddress = (address) => {
  const parts = address.split(',').map((p) => p.trim()).filter(Boolean);
  return parts.find((p) => YEREVAN_RE.test(p)) ?? (parts.length > 1 ? parts[parts.length - 1] : 'Երևան');
};

const FLAG_ICONS = {
  hy: (
    <svg className="lang-flag-svg" viewBox="0 0 24 16" aria-hidden="true">
      <rect width="24" height="5.33" y="0" fill="#D90012" />
      <rect width="24" height="5.34" y="5.33" fill="#0033A0" />
      <rect width="24" height="5.33" y="10.67" fill="#F2A800" />
    </svg>
  ),
  en: (
    <svg className="lang-flag-svg" viewBox="0 0 24 16" aria-hidden="true">
      <rect width="24" height="16" fill="#012169" />
      <path d="M0,0 L24,16 M24,0 L0,16" stroke="#FFFFFF" strokeWidth="2.8" />
      <path d="M0,0 L24,16 M24,0 L0,16" stroke="#C8102E" strokeWidth="1.4" />
      <path d="M12,0 V16 M0,8 H24" stroke="#FFFFFF" strokeWidth="4.4" />
      <path d="M12,0 V16 M0,8 H24" stroke="#C8102E" strokeWidth="2.6" />
    </svg>
  ),
  ru: (
    <svg className="lang-flag-svg" viewBox="0 0 24 16" aria-hidden="true">
      <rect width="24" height="5.33" y="0" fill="#FFFFFF" />
      <rect width="24" height="5.34" y="5.33" fill="#0039A6" />
      <rect width="24" height="5.33" y="10.67" fill="#D52B1E" />
    </svg>
  )
};

const LANG_OPTIONS = [
  { code: 'hy', label: 'ՀԱՅ', title: 'Հայերեն' },
  { code: 'en', label: 'ENG', title: 'English' },
  { code: 'ru', label: 'РУС', title: 'Русский' }
];

// 1 … 4 5 6 … 12 — always keeps first, last and the neighbours of the current page.
const pageNumbers = (page, total) => {
  const keep = new Set([1, total, page - 1, page, page + 1]);
  const out = [];
  let prev = 0;
  for (let n = 1; n <= total; n += 1) {
    if (!keep.has(n)) continue;
    if (n - prev > 1) out.push('…');
    out.push(n);
    prev = n;
  }
  return out;
};

export default function App() {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeNav, setActiveNav] = useState('logo');
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState('default');

  const [isContactOpen, setIsContactOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const [currentView, setCurrentView] = useState('story');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register' | 'verify-email' | 'forgot'
  const [authFirstName, setAuthFirstName] = useState('');
  const [authLastName, setAuthLastName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [authIdentifier, setAuthIdentifier] = useState('');
  const [authError, setAuthError] = useState('');
  const [pendingVerifyEmail, setPendingVerifyEmail] = useState('');

  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryStep, setRecoveryStep] = useState('request'); // 'request' | 'sent' | 'reset' (arrives via the emailed link)
  const [recoveryToken, setRecoveryToken] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [activeCategory, setActiveCategory] = useState(null);
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');

  const [lang, setLang] = useState('hy');
  const [isCheckoutModalOpen, setIsCheckoutModalOpen] = useState(false);
  const [checkoutMethod, setCheckoutMethod] = useState('delivery'); // 'delivery' | 'pickup'
  const [checkoutFirstName, setCheckoutFirstName] = useState('');
  const [checkoutLastName, setCheckoutLastName] = useState('');
  const [checkoutPhone, setCheckoutPhone] = useState('');
  const [checkoutEmail, setCheckoutEmail] = useState('');
  const [checkoutAddress, setCheckoutAddress] = useState('');
  const [checkoutNotes, setCheckoutNotes] = useState('');
  const [checkoutPaymentMethod, setCheckoutPaymentMethod] = useState('cash'); // card payments are not enabled yet: the storefront never collects card data
  const [isMapPickerOpen, setIsMapPickerOpen] = useState(false);
  const mapPinRef = useRef({ lat: 40.1872, lng: 44.5152 });
  const mapContainerRef = useRef(null);
  const leafletMapRef = useRef(null);
  const leafletMarkerRef = useRef(null);
  const [confirmedOrderTotal, setConfirmedOrderTotal] = useState(0);
  const [showOrderConfirmModal, setShowOrderConfirmModal] = useState(false);
  const [confirmedOrderNumber, setConfirmedOrderNumber] = useState('');
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const [infoModal, setInfoModal] = useState(null);
  const [isCatalogDrawerOpen, setIsCatalogDrawerOpen] = useState(false);
  const [activeCatalogCatId, setActiveCatalogCatId] = useState('all');

  const [orderName, setOrderName] = useState('');
  const [orderPhone, setOrderPhone] = useState('');
  const [orderAddress, setOrderAddress] = useState('');
  const [orderNote, setOrderNote] = useState('');

  const [contactPhone, setContactPhone] = useState('');
  const [callbackConfirmedPhone, setCallbackConfirmedPhone] = useState('');

  const t = translations[lang] || translations.hy;

  const apiMessage = (error) => {
    if (error?.isNetwork) return t.networkErrorMsg;
    if (error?.status === 429) return t.tooManyRequestsMsg;
    return t.genericErrorMsg;
  };

  // Cart/wishlist failures reach us from the hooks (already rolled back); we only word them.
  const notifyError = (error) => {
    if (error?.code === 'out_of_stock') return triggerToast(t.outOfStockLabel);
    if (error?.code === 'stock') return triggerToast(t.onlyAvailableMsg.replace('{n}', error.available));
    const available = error?.status === 409 ? /^Only (\d+) available/.exec(error.message)?.[1] : null;
    if (available) return triggerToast(t.onlyAvailableMsg.replace('{n}', available));
    return triggerToast(apiMessage(error));
  };

  const auth = useAuth();
  const currentUser = auth.user;
  const identity = currentUser?.id ?? 'guest'; // refetch prices (retail vs wholesale) when this changes
  const {
    cart: cartView,
    add: addToCartRequest,
    decrease: decreaseCartQty,
    remove: removeFromCart,
    reload: reloadCart
  } = useCart({ user: currentUser, lang, onError: notifyError });
  const cart = cartView.items;
  const { wishlist, toggle: toggleWishlistItem } = useWishlist({ user: currentUser, lang, onError: notifyError });
  const catalog = useCatalog({
    query: searchQuery,
    category: activeCategory,
    minPrice,
    maxPrice,
    sortBy,
    lang,
    identity
  });
  const filteredProducts = catalog.items;
  const categories = useCategories(lang);
  const drawerPreview = useCategoryPreview(activeCatalogCatId, isCatalogDrawerOpen, lang);
  const [wishlistTab, setWishlistTab] = useState('all');
  const [wishlistSort, setWishlistSort] = useState('recent');
  const carouselRef = useRef(null);
  const activeCategoryName = categories.find((c) => c.slug === activeCategory)?.name ?? '';

  const productsRef = useRef(null);
  const returnStateRef = useRef({ view: 'catalog', nav: 'home', scrollY: 0 });

  useEffect(() => {
    if (!isCatalogDrawerOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsCatalogDrawerOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCatalogDrawerOpen]);

  useEffect(() => {
    if (!isCheckoutModalOpen || checkoutMethod !== 'delivery' || !isMapPickerOpen) {
      if (leafletMapRef.current) {
        leafletMapRef.current.remove();
        leafletMapRef.current = null;
        leafletMarkerRef.current = null;
      }
      return;
    }

    const L = window.L;
    if (!L || !mapContainerRef.current) return;

    if (leafletMapRef.current) {
      leafletMapRef.current.remove();
    }

    const map = L.map(mapContainerRef.current, {
      center: [mapPinRef.current.lat, mapPinRef.current.lng],
      zoom: 14,
      zoomControl: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19
    }).addTo(map);

    const marker = L.marker([mapPinRef.current.lat, mapPinRef.current.lng], {
      draggable: true
    }).addTo(map);

    const reverseGeocode = async (lat, lng) => {
      const fallback = `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&accept-language=${lang}`
        );
        if (!res.ok) throw new Error('geocode failed');
        const data = await res.json();
        const addr = data.address || {};
        const road = addr.road || addr.pedestrian || addr.suburb || '';
        const house = addr.house_number ? ` ${addr.house_number}` : '';
        const city = addr.city || addr.town || addr.state || '';
        const formatted = [road ? `${road}${house}` : '', city].filter(Boolean).join(', ');
        setCheckoutAddress(formatted || data.display_name || fallback);
      } catch {
        setCheckoutAddress(fallback);
      }
    };

    map.on('click', (e) => {
      const { lat, lng } = e.latlng;
      marker.setLatLng([lat, lng]);
      mapPinRef.current = { lat, lng };
      reverseGeocode(lat, lng);
    });

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      mapPinRef.current = { lat: pos.lat, lng: pos.lng };
      reverseGeocode(pos.lat, pos.lng);
    });

    leafletMapRef.current = map;
    leafletMarkerRef.current = marker;

    setTimeout(() => {
      map.invalidateSize();
    }, 100);

    return () => {
      map.remove();
      leafletMapRef.current = null;
      leafletMarkerRef.current = null;
    };
  }, [isCheckoutModalOpen, checkoutMethod, isMapPickerOpen, lang]);

  const triggerToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 2200);
  };

  const openLogoStory = () => {
    setCurrentView('story');
    setActiveNav('logo');
    setSelectedProduct(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openMainProducts = () => {
    setActiveNav('home');
    setCurrentView('catalog');
    setSelectedProduct(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCatalogList = () => {
    setActiveNav('catalog-list');
    setCurrentView('catalog-list');
    setSelectedProduct(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openProductDetail = (product) => {
    returnStateRef.current = {
      view: currentView,
      nav: activeNav,
      scrollY: window.scrollY
    };
    setSelectedProduct(product);
    setCurrentView('product');
    setActiveNav('catalog');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const returnFromProductDetail = () => {
    const { view, nav, scrollY } = returnStateRef.current;
    setSelectedProduct(null);
    setCurrentView(view);
    setActiveNav(nav);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        window.scrollTo({ top: scrollY, behavior: 'instant' });
      });
    });
  };

  const resetFilters = () => {
    setSearchQuery('');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('default');
    setActiveCategory(null);
  };

  const addToCart = (product) => {
    if (addToCartRequest(product)) triggerToast(`${t.addedToCart} ${product.name}`);
  };

  const wishlistVisible = wishlist
    .filter((p) => (wishlistTab === 'in' ? p.inStock : wishlistTab === 'out' ? !p.inStock : true))
    .sort((x, y) => {
      if (wishlistSort === 'price-asc') return x.price - y.price;
      if (wishlistSort === 'price-desc') return y.price - x.price;
      if (wishlistSort === 'name') return x.name.localeCompare(y.name);
      return 0;
    });

  const relatedSource =
    currentView === 'product' ? selectedProduct : currentView === 'cart' ? cart[0] : null;
  const relatedRaw = useCategoryPreview(
    relatedSource?.categorySlug,
    Boolean(relatedSource?.categorySlug),
    lang,
    12
  );
  const relatedProducts = relatedRaw.filter(
    (p) => p.id !== relatedSource?.id && !cart.some((c) => c.id === p.id)
  );

  const scrollCarousel = (dir) => {
    carouselRef.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  const renderCarousel = (title) =>
    relatedProducts.length === 0 ? null : (
      <section className="related-section">
        <h2 className="related-title">{title}</h2>
        <div className="related-carousel">
          <button type="button" className="related-arrow" onClick={() => scrollCarousel(-1)} aria-label="Previous">
            <i className="fa-solid fa-arrow-left"></i>
          </button>
          <div className="related-track" ref={carouselRef}>
            {relatedProducts.map((product) => (
              <article key={product.id} className="product-card related-card">
                <div className="product-image-frame" onClick={() => openProductDetail(product)}>
                  <img src={product.image} alt={product.name} loading="lazy" />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleWishlist(product);
                    }}
                    className={`wishlist-heart-btn ${wishlist.some((w) => w.id === product.id) ? 'wishlisted' : ''}`}
                    aria-label="Wishlist"
                  >
                    <i className={`${wishlist.some((w) => w.id === product.id) ? 'fa-solid' : 'fa-regular'} fa-heart`}></i>
                  </button>
                </div>
                <div className="product-body">
                  <h3 className="product-name product-name-clickable" onClick={() => openProductDetail(product)}>
                    {product.name}
                  </h3>
                  <div className="product-price-row">
                    <span className="product-price">{product.price.toLocaleString()} {t.currency}</span>
                    {product.comparePrice > product.price && (
                      <span className="product-price-old">{product.comparePrice.toLocaleString()} {t.currency}</span>
                    )}
                  </div>
                </div>
                <div className="product-actions">
                  <button type="button" className="product-add-btn" onClick={() => addToCart(product)} disabled={!product.inStock}>
                    <i className="fa-solid fa-cart-shopping"></i>
                    <span>{t.addToCart}</span>
                  </button>
                  <button type="button" className="product-buy-btn" onClick={() => buyNow(product)} disabled={!product.inStock}>
                    {t.buyNow}
                  </button>
                </div>
              </article>
            ))}
          </div>
          <button type="button" className="related-arrow" onClick={() => scrollCarousel(1)} aria-label="Next">
            <i className="fa-solid fa-arrow-right"></i>
          </button>
        </div>
      </section>
    );

  const renderBreadcrumb = (current) => (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      <button type="button" onClick={openMainProducts}>{t.navHome}</button>
      <i className="fa-solid fa-angle-right"></i>
      {current.mid && (
        <>
          <button type="button" onClick={current.mid.onClick}>{current.mid.label}</button>
          <i className="fa-solid fa-angle-right"></i>
        </>
      )}
      <span>{current.label}</span>
    </nav>
  );

  // Puts the product in the cart (once) and jumps straight to the cart page, where checkout lives.
  const buyNow = (product) => {
    if (!cart.some((item) => item.id === product.id)) addToCartRequest(product);
    setActiveNav('cart');
    setCurrentView('cart');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleWishlist = async (product) => {
    const nowWishlisted = await toggleWishlistItem(product);
    if (nowWishlisted !== null) triggerToast(nowWishlisted ? t.addedToWishlist : t.removedFromWishlist);
  };

  const totalCartCount = cart.reduce((sum, item) => sum + item.qty, 0);
  const cartTotalAmount = cartView.subtotal; // the server's figure, never a client-side sum
  const deliveryFee = checkoutMethod === 'delivery' ? cartView.shipping : 0;
  const finalOrderTotal = cartTotalAmount + deliveryFee;

  const authErrorMessage = (error) => {
    if (error?.isNetwork) return t.networkErrorMsg;
    switch (error?.status) {
      case 401:
        return t.invalidCredentials;
      case 409:
        return t.emailAlreadyExists;
      case 429:
        return t.tooManyRequestsMsg;
      case 422: {
        const fields = Array.isArray(error.detail) ? error.detail.flatMap((d) => d.loc ?? []) : [];
        if (fields.includes('password') || fields.includes('new_password')) return t.passwordPolicyError;
        if (fields.includes('phone')) return t.invalidPhoneMsg;
        return t.fillRequiredFieldsToast;
      }
      default:
        return t.genericErrorMsg;
    }
  };

  const clearAuthForm = () => {
    setAuthFirstName('');
    setAuthLastName('');
    setAuthEmail('');
    setAuthPhone('');
    setAuthPassword('');
    setAuthIdentifier('');
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    if (authBusy) return;
    setAuthError('');

    if (authMode === 'register') {
      const email = authEmail.trim();
      const phone = authPhone.trim();
      if (!authFirstName.trim() || !authLastName.trim() || !email || !phone || !authPassword) {
        setAuthError(t.fillRequiredFieldsToast);
        return;
      }
      if (!PHONE_RE.test(phone)) {
        setAuthError(t.invalidPhoneMsg);
        return;
      }
      if (!passwordMeetsPolicy(authPassword)) {
        setAuthError(t.passwordPolicyError);
        return;
      }
      setAuthBusy(true);
      try {
        // The API signs the new customer in (HttpOnly cookies) and emails a verification link.
        const user = await auth.register({
          account_type: 'individual',
          email,
          password: authPassword,
          first_name: authFirstName.trim(),
          last_name: authLastName.trim(),
          phone
        });
        clearAuthForm();
        setPendingVerifyEmail(user.email);
        setAuthMode('verify-email');
      } catch (error) {
        setAuthError(authErrorMessage(error));
      } finally {
        setAuthBusy(false);
      }
      return;
    }

    if (authMode === 'login') {
      if (!authIdentifier.trim() || !authPassword) {
        setAuthError(t.fillRequiredFieldsToast);
        return;
      }
      setAuthBusy(true);
      try {
        await auth.login(authIdentifier.trim(), authPassword);
        clearAuthForm();
        setCurrentView('profile');
        triggerToast(t.loggedInToast);
      } catch (error) {
        setAuthError(authErrorMessage(error));
      } finally {
        setAuthBusy(false);
      }
    }
  };

  const handleResendVerification = async () => {
    try {
      await auth.resendVerification();
      triggerToast(t.verificationResentToast);
    } catch (error) {
      setAuthError(authErrorMessage(error));
    }
  };

  const handleContinueAfterRegister = () => {
    setAuthError('');
    setAuthMode('login');
    setCurrentView('profile');
  };

  const handleLogout = async () => {
    await auth.logout();
    setCurrentView('story');
    triggerToast(t.loggedOutToast);
  };

  const handleRecoveryRequest = async (e) => {
    e.preventDefault();
    if (authBusy) return;
    setAuthError('');
    setAuthBusy(true);
    try {
      // The API always answers 202, so this never reveals whether the email has an account.
      await auth.forgotPassword(recoveryIdentifier.trim());
      setRecoveryStep('sent');
    } catch (error) {
      setAuthError(authErrorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleRecoveryReset = async (e) => {
    e.preventDefault();
    if (authBusy) return;
    setAuthError('');
    if (!passwordMeetsPolicy(recoveryNewPassword)) {
      setAuthError(t.passwordPolicyError);
      return;
    }
    setAuthBusy(true);
    try {
      await auth.resetPassword(recoveryToken, recoveryNewPassword);
      setRecoveryToken('');
      setRecoveryStep('request');
      setRecoveryNewPassword('');
      setAuthMode('login');
      triggerToast(t.passwordResetSuccess);
    } catch (error) {
      setAuthError(error?.status === 400 ? t.verifyLinkInvalid : authErrorMessage(error));
    } finally {
      setAuthBusy(false);
    }
  };

  // Emailed links open /reset-password?token=… and /verify-email?token=… (see backend README).
  useEffect(() => {
    const { pathname, search } = window.location;
    if (pathname !== '/reset-password' && pathname !== '/verify-email') return;
    const token = new URLSearchParams(search).get('token');
    // A one-time token must not stay in the address bar, history or a Referer header.
    window.history.replaceState(null, '', '/');
    if (!token) return;
    if (pathname === '/reset-password') {
      setRecoveryToken(token);
      setRecoveryStep('reset');
      setAuthMode('forgot');
      setCurrentView('auth');
    } else {
      auth
        .verifyEmail(token)
        .then(() => triggerToast(t.emailVerifiedToast))
        .catch(() => triggerToast(t.verifyLinkInvalid));
    }
    // Runs once on load: the token is consumed above.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openCheckoutModal = () => {
    const nameParts = (orderName || currentUser?.name || '').trim().split(/\s+/);
    setCheckoutFirstName(currentUser?.firstName || nameParts[0] || '');
    setCheckoutLastName(currentUser?.lastName || nameParts.slice(1).join(' ') || '');
    setCheckoutPhone(orderPhone || currentUser?.phone || '');
    setCheckoutEmail(currentUser?.email || '');
    setCheckoutAddress(orderAddress || '');
    setCheckoutNotes(orderNote || '');
    setIsCheckoutModalOpen(true);
  };

  const handleConfirmOrder = async (e) => {
    e.preventDefault();
    if (isSubmittingOrder) return;
    const firstName = checkoutFirstName.trim();
    const lastName = checkoutLastName.trim();
    const phone = checkoutPhone.trim();
    const email = checkoutEmail.trim() || currentUser?.email || '';
    const address = checkoutAddress.trim();
    const delivery = checkoutMethod === 'delivery';

    if (!firstName || !lastName || !phone || (delivery && !address) || (!currentUser && !email)) {
      triggerToast(t.fillRequiredFieldsToast);
      return;
    }
    if (!PHONE_RE.test(phone)) {
      triggerToast(t.invalidPhoneMsg);
      return;
    }
    if (cart.length === 0) return;
    if (cart.some((item) => !item.inStock)) {
      triggerToast(t.orderShortageMsg);
      return;
    }

    setIsSubmittingOrder(true);
    try {
      const order = await checkoutApi.placeOrder({
        delivery_method: delivery ? 'express' : 'pickup',
        payment_method: 'cash_on_delivery',
        customer: { name: `${firstName} ${lastName}`, phone, ...(email ? { email } : {}) },
        ...(delivery ? { shipping_address: { city: cityFromAddress(address), address } } : {}),
        notes: checkoutNotes.trim() || null
      });
      guestToken.clear(); // the server emptied the cart in the same transaction as the order
      setConfirmedOrderTotal(toNumber(order.total_amount));
      setConfirmedOrderNumber(order.order_number);
      setIsCheckoutModalOpen(false);
      setShowOrderConfirmModal(true);
      reloadCart();
    } catch (error) {
      if (error?.status === 409 && error.detail?.shortages) {
        triggerToast(t.orderShortageMsg);
        reloadCart(); // show what is really available now
      } else if (error?.isNetwork || error?.status === 429) {
        triggerToast(apiMessage(error));
      } else {
        triggerToast(t.checkoutErrorMsg);
      }
    } finally {
      setIsSubmittingOrder(false);
    }
  };

  const selectCategory = (slug) => {
    setSearchQuery('');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('default');
    setActiveCategory(slug);
    setIsCatalogDrawerOpen(false);
    openMainProducts();
  };

  const goToCatalogPage = async (n) => {
    await catalog.goToPage(n);
    productsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const renderCatalogFooter = (showInitialStatus) => (
    <div className="catalog-footer" aria-live="polite">
      {showInitialStatus && catalog.loading && <p className="catalog-status">{t.loadingLabel}</p>}
      {showInitialStatus && catalog.error && <p className="catalog-status">{t.productsLoadError}</p>}
      {!catalog.loading && catalog.totalPages > 1 && (
        <nav className="pagination" aria-label="Pagination">
          <button
            type="button"
            className="page-btn"
            onClick={() => goToCatalogPage(catalog.page - 1)}
            disabled={catalog.page <= 1 || catalog.loadingMore}
            aria-label="Previous page"
          >
            <i className="fa-solid fa-angle-left"></i>
          </button>
          {pageNumbers(catalog.page, catalog.totalPages).map((n, idx) =>
            n === '…' ? (
              <span key={`gap-${idx}`} className="page-gap">…</span>
            ) : (
              <button
                key={n}
                type="button"
                className={`page-btn ${n === catalog.page ? 'active' : ''}`}
                onClick={() => goToCatalogPage(n)}
                disabled={catalog.loadingMore}
                aria-current={n === catalog.page ? 'page' : undefined}
              >
                {n}
              </button>
            )
          )}
          <button
            type="button"
            className="page-btn"
            onClick={() => goToCatalogPage(catalog.page + 1)}
            disabled={catalog.page >= catalog.totalPages || catalog.loadingMore}
            aria-label="Next page"
          >
            <i className="fa-solid fa-angle-right"></i>
          </button>
        </nav>
      )}
    </div>
  );

  return (
    <div className="site-shell">
      {toastMessage && (
        <div className="dynamic-toast">
          <i className="fa-solid fa-circle-check"></i>
          <span>{toastMessage}</span>
        </div>
      )}

      {/* 1. Top Green Utility Bar */}
      <div className="top-utility-bar">
        <div className="top-utility-inner">
          <div className="top-utility-left">
            <span>{t.deliveryBanner}</span>
          </div>

          <div className="top-utility-right">
            <div className="lang-switcher" role="group" aria-label="Language">
              {LANG_OPTIONS.map((opt) => (
                <button
                  key={opt.code}
                  type="button"
                  className={`lang-flag-btn ${lang === opt.code ? 'active' : ''}`}
                  onClick={() => setLang(opt.code)}
                  title={opt.title}
                  aria-pressed={lang === opt.code}
                >
                  {FLAG_ICONS[opt.code]}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>

            <span className="utility-divider" />

            <button
              type="button"
              className="utility-link-btn"
              onClick={() => setIsContactOpen(!isContactOpen)}
            >
              {t.contacts}
            </button>

            {isContactOpen && (
              <div className="contact-dropdown">
                <a href="tel:+37494556867">
                  <i className="fa-solid fa-phone"></i> +374 94 55-68-67
                </a>
                <a href="tel:+37493311171">
                  <i className="fa-solid fa-phone"></i> +374 93 31-11-71
                </a>
              </div>
            )}

            <span className="utility-divider" />

            <button
              type="button"
              className="utility-link-btn"
              onClick={() => {
                setActiveNav('about');
                setCurrentView('about');
              }}
            >
              {t.aboutUs}
            </button>

            <span className="utility-divider" />

            {currentUser ? (
              <button
                type="button"
                className="utility-link-btn"
                onClick={() => setCurrentView('profile')}
                title={t.userProfileTitle}
              >
                <i className="fa-regular fa-user"></i>
                <span>{currentUser.name}</span>
              </button>
            ) : (
              <button
                type="button"
                className="utility-link-btn"
                onClick={() => {
                  setAuthError('');
                  setAuthMode('login');
                  setCurrentView('auth');
                }}
              >
                {t.login}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Main Header + Yellow Navigation Strip */}
      <header className="main-header">
        <div className="main-header-inner">
          <button
            type="button"
            className="brand-block"
            onClick={openLogoStory}
            aria-label="LAVNA Պատմություն"
            title="Բացել LAVNA-ի պատմությունը"
          >
            <img src="/figma/logo.png" alt="LAVNA Logo" className="brand-logo-img" />
          </button>

          <div className="yellow-nav-strip">
            <nav className="nav-links-row">
              <button
                type="button"
                className={`nav-link-item ${activeNav === 'home' && currentView === 'catalog' ? 'active' : ''}`}
                onClick={() => {
                  setIsFilterOpen(false);
                  openMainProducts();
                }}
              >
                {t.navHome}
              </button>
              <button
                type="button"
                className={`nav-link-item ${isCatalogDrawerOpen || currentView === 'catalog-list' ? 'active' : ''}`}
                onClick={() => setIsCatalogDrawerOpen((prev) => !prev)}
              >
                {t.navCatalog}
              </button>
              <button
                type="button"
                className={`nav-link-item nav-link-filter ${currentView === 'catalog' && isFilterOpen ? 'active' : ''}`}
                onClick={() => {
                  setIsFilterOpen(true);
                  setActiveNav('filter');
                  setCurrentView('catalog');
                  setSelectedProduct(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                {t.navFilter}
              </button>
              <button
                type="button"
                className={`nav-link-item ${currentView === 'contact' ? 'active' : ''}`}
                onClick={() => {
                  setActiveNav('contact');
                  setCurrentView('contact');
                }}
              >
                {t.navContact}
              </button>
              <button
                type="button"
                className={`nav-link-item nav-link-with-icon ${currentView === 'wishlist' ? 'active' : ''}`}
                onClick={() => {
                  setActiveNav('wishlist');
                  setCurrentView('wishlist');
                }}
              >
                <i className="fa-regular fa-heart"></i>
                <span>{t.navWishlist} ({wishlist.length})</span>
              </button>
              <button
                type="button"
                className={`nav-link-item nav-link-with-icon ${currentView === 'cart' ? 'active' : ''}`}
                onClick={() => {
                  setActiveNav('cart');
                  setCurrentView('cart');
                }}
              >
                <i className="fa-solid fa-cart-shopping"></i>
                <span>{t.navCart} ({totalCartCount})</span>
              </button>
            </nav>

            <div className="header-search-box">
              <input
                type="text"
                placeholder={t.headerSearchPlaceholder}
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentView('catalog');
                  setActiveNav('catalog');
                }}
              />
              <i className="fa-solid fa-magnifying-glass"></i>
            </div>
          </div>
        </div>
      </header>

      {/* 3. Main Content */}
      <main className="main-content">
        {/* LOGO STORY MAIN PAGE */}
        {currentView === 'story' && (
          <div
            className="story-main-page"
            onClick={openMainProducts}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openMainProducts();
              }
            }}
            aria-label="Բացել ապրանքների ցանկը"
          >
            {/* Hero */}
            <section className="hero-card story-hero-card">
              <span className="story-hero-watermark" aria-hidden="true">LAVNA</span>
              <div className="hero-content story-hero-content">
                <h1
                  className="hero-title story-clickable-title"
                  onClick={(e) => {
                    e.stopPropagation();
                    openMainProducts();
                  }}
                >
                  {t.storyHeroTitle}
                </h1>
                <p className="hero-subtitle">{t.storySubtitle}</p>
                <button
                  type="button"
                  className="hero-cta"
                  onClick={(e) => {
                    e.stopPropagation();
                    openMainProducts();
                  }}
                >
                  {t.openCatalogBtn}
                </button>
              </div>
            </section>

            {/* Stats */}
            <section className="story-stats-strip">
              <div className="story-stat-card">
                <span className="story-stat-value">1500+</span>
                <span className="story-stat-label">{t.statProductsLabel}</span>
              </div>
              <div className="story-stat-card">
                <span className="story-stat-value">100%</span>
                <span className="story-stat-label">{t.statQualityLabel}</span>
              </div>
              <div className="story-stat-card">
                <span className="story-stat-value">{t.statDeliveryValue}</span>
                <span className="story-stat-label">{t.statDeliveryLabel}</span>
              </div>
              <div className="story-stat-card">
                <span className="story-stat-value">1–2</span>
                <span className="story-stat-label">{t.deliveryBanner}</span>
              </div>
            </section>

            {/* About */}
            <section className="story-split-section">
              <span className="story-section-tag">ՄԵՐ ՄԱՍԻՆ</span>
              <img
                src="/figma/about.png"
                alt="LAVNA"
                className="story-split-photo"
              />
              <div className="story-split-copy">
                <h2>Ամեն մի նախագիծ սկսվում է վստահությունից</h2>
                <p>
                  Մենք համագործակցում ենք փորձված մասնագետների հետ և ապահովում ենք բարձրորակ անհրաժեշտ ապրանքներ՝ ամենօրյա աշխատանքներից մինչև մասնագիտական խնդիրների լուծում։
                </p>
                <ul className="story-split-highlights">
                  <li>Անհրաժեշտ պարագաների առկայություն</li>
                  <li>Արագ առաքում ամբողջ Հայաստանում</li>
                  <li>Մասնագիտական աջակցություն</li>
                </ul>
              </div>
            </section>

            {/* Values list */}
            <section className="story-values-grid">
              <div className="story-values-side">
                <h2 className="story-section-heading">ՍԵՐՎԻՍՆԵՐ</h2>
                <button
                  type="button"
                  className="hero-cta"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveNav('contact');
                    setCurrentView('contact');
                  }}
                >
                  {t.navContact}
                </button>
              </div>
              <div className="story-values-list">
                {[
                  [t.storyValue1Title, t.storyValue1Desc],
                  [t.storyValue2Title, t.storyValue2Desc],
                  [t.storyValue3Title, t.storyValue3Desc],
                  [t.storyValue4Title, t.storyValue4Desc]
                ].map(([title, desc], idx) => (
                  <div className="story-value-item" key={idx}>
                    <span className="story-value-num">{String(idx + 1).padStart(2, '0')}</span>
                    <div className="story-value-body">
                      <h4>{title}</h4>
                      {idx === 0 && <p>{desc}</p>}
                    </div>
                    <img src="/figma/plus.svg" alt="" className="story-value-plus" />
                  </div>
                ))}
              </div>
            </section>

            {/* Chapters */}
            <h2 className="story-section-heading story-chapters-heading">ՄԵՐ ԱՐԺԵՔՆԵՐՆ ՈՒ ՄՈՏԵՑՈՒՄԸ</h2>
            <section className="story-chapters-grid">
              <article className="story-chapter-card" style={{ backgroundImage: 'url(/figma/card1.png)' }}>
                <span className="story-chapter-num">01</span>
                <h3>Ինչպես սկսվեց ամեն ինչ</h3>
                <p>
                  Մենք տեսանք, թե որքան դժվար է վստահելի նյութեր գտնել մեկ վայրում։ LAVNA-ն ստեղծվեց՝ համախմբելու փորձված արտադրողներին և վարպետների իրական կարիքները։
                </p>
              </article>
              <article className="story-chapter-card story-chapter-accent" style={{ backgroundImage: 'url(/figma/card2.png)' }}>
                <span className="story-chapter-num">02</span>
                <h3>Ընտրված՝ փորձով</h3>
                <p>
                  Կատալոգում ներառված յուրաքանչյուր նմուշ անցնում է գործնական ստուգում, որպեսզի ծառայի երկար, հուսալի և անվտանգ՝ ցանկացած աշխատանքում։
                </p>
              </article>
              <article className="story-chapter-card story-chapter-dark" style={{ backgroundImage: 'url(/figma/card3.png)' }}>
                <span className="story-chapter-num">03</span>
                <h3>Գործընկերներ՝ յուրաքանչյուր փուլում</h3>
                <p>
                  Անկախ նրանից՝ փոքր վերանորոգում է, թե մեծ շինարարություն, մենք արագ արձագանքում ենք և օգնում ընտրել ճիշտ լուծումը։
                </p>
              </article>
            </section>
          </div>
        )}

        {/* PRODUCT CATALOG VIEW */}
        {currentView === 'catalog' && (
          <section className="products-section" ref={productsRef}>
            {/* Catalog & Filter Bar */}
            <div className="catalog-toolbar">
              <div className="catalog-toolbar-actions">
                <button
                  type="button"
                  className="catalog-mode-btn"
                  onClick={openCatalogList}
                >
                  <i className="fa-solid fa-list-ul"></i>
                  <span>{t.catalogListBtn}</span>
                </button>

                <button
                  type="button"
                  className={`catalog-mode-btn ${isFilterOpen ? 'active' : ''}`}
                  onClick={() => setIsFilterOpen((prev) => !prev)}
                >
                  <i className="fa-solid fa-sliders"></i>
                  <span>{t.filterBtn}</span>
                </button>

                <div className="catalog-inline-search">
                  <i className="fa-solid fa-magnifying-glass"></i>
                  <input
                    type="text"
                    placeholder={t.searchPlaceholder}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label={t.searchPlaceholder}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      className="catalog-inline-clear"
                      onClick={() => setSearchQuery('')}
                      aria-label={t.clearFilters}
                    >
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  )}
                </div>
              </div>

              {(searchQuery || minPrice || maxPrice || sortBy !== 'default') && (
                <button
                  type="button"
                  className="filter-pill-btn"
                  onClick={resetFilters}
                >
                  <i className="fa-solid fa-rotate-left"></i>
                  <span>{t.clearFilters}</span>
                </button>
              )}
            </div>

            {/* Expandable Filter Panel */}
            {isFilterOpen && (
              <div className="filter-panel-wrap">
                <div className="filter-panel">
                  <div className="filter-field">
                    <label htmlFor="filter-search">{t.searchPlaceholder}</label>
                    <input
                      id="filter-search"
                      type="text"
                      placeholder={t.searchPlaceholder}
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>

                  <div className="filter-field">
                    <label htmlFor="filter-min">{t.minPrice} ({t.currency})</label>
                    <input
                      id="filter-min"
                      type="number"
                      min="0"
                      step="100"
                      placeholder="0"
                      value={minPrice}
                      onChange={(e) => setMinPrice(e.target.value)}
                    />
                  </div>

                  <div className="filter-field">
                    <label htmlFor="filter-max">{t.maxPrice} ({t.currency})</label>
                    <input
                      id="filter-max"
                      type="number"
                      min="0"
                      step="100"
                      placeholder="0"
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(e.target.value)}
                    />
                  </div>

                  <div className="filter-field">
                    <label htmlFor="filter-sort">{t.sortBy}</label>
                    <select
                      id="filter-sort"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                    >
                      <option value="default">{t.sortDefault}</option>
                      <option value="price-asc">{t.sortPriceAsc}</option>
                      <option value="price-desc">{t.sortPriceDesc}</option>
                      <option value="name-asc">{t.sortNameAsc}</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {activeCategory && (
              <div className="catalog-active-filter">
                <button
                  type="button"
                  className="filter-pill-btn"
                  onClick={() => setActiveCategory(null)}
                  aria-label={t.clearFilterLabel}
                  title={t.clearFilterLabel}
                >
                  <span>{activeCategoryName}</span>
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>
            )}

            {catalog.loading ? (
              <div className="empty-state" role="status">
                <i className="fa-solid fa-spinner fa-spin"></i>
                <p>{t.loadingLabel}</p>
              </div>
            ) : catalog.error ? (
              <div className="empty-state" role="alert">
                <i className="fa-solid fa-triangle-exclamation"></i>
                <p>{t.productsLoadError}</p>
                <button type="button" className="lavna-btn-green" onClick={resetFilters}>
                  {t.retryBtn}
                </button>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="empty-state">
                <i className="fa-solid fa-box-open"></i>
                <p>{t.noProductsFound}</p>
                <button
                  type="button"
                  className="lavna-btn-green"
                  onClick={resetFilters}
                >
                  {t.showAllCatalog}
                </button>
              </div>
            ) : (
              <div className="products-grid">
                {filteredProducts.map((product) => {
                  const isWishlisted = wishlist.some((w) => w.id === product.id);
                  const cartItem = cart.find((c) => c.id === product.id);

                  return (
                    <article key={product.id} className="product-card">
                      <div
                        className="product-image-frame"
                        onClick={() => openProductDetail(product)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            openProductDetail(product);
                          }
                        }}
                        aria-label={`Բացել ${product.name}`}
                      >
                        <span
                          className="product-zoom-badge"
                          title="Պահեք մկնիկը՝ նկարը մեծացնելու համար"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <i className="fa-solid fa-magnifying-glass-plus"></i>
                        </span>

                        <img src={product.image} alt={product.name} loading="lazy" />

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleWishlist(product);
                          }}
                          className={`wishlist-heart-btn ${isWishlisted ? 'wishlisted' : ''}`}
                          aria-label="Ավելացնել հավանածներում"
                        >
                          <i
                            className={`${isWishlisted ? 'fa-solid' : 'fa-regular'} fa-heart`}
                          ></i>
                        </button>
                      </div>

                      <div className="product-body">
                        <h3
                          className="product-name product-name-clickable"
                          onClick={() => openProductDetail(product)}
                        >
                          {product.name}
                        </h3>
                        <div className="product-price-row">
                          <span className="product-price">
                            {product.price.toLocaleString()} {t.currency}
                          </span>
                          {product.comparePrice > product.price && (
                            <span className="product-price-old">
                              {product.comparePrice.toLocaleString()} {t.currency}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="product-actions">
                      {cartItem ? (
                        <div className="product-qty-stepper">
                          <button
                            type="button"
                            onClick={() => decreaseCartQty(product.id)}
                            aria-label="Decrease"
                          >
                            -
                          </button>
                          <span>{cartItem.qty}</span>
                          <button
                            type="button"
                            onClick={() => addToCart(product)}
                            aria-label="Increase"
                          >
                            +
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="product-add-btn"
                          onClick={() => addToCart(product)}
                          disabled={!product.inStock}
                        >
                          <i className="fa-solid fa-cart-shopping"></i>
                          <span>{product.inStock ? t.addToCart : t.outOfStockLabel}</span>
                        </button>
                      )}
                        <button
                          type="button"
                          className="product-buy-btn"
                          onClick={() => buyNow(product)}
                          disabled={!product.inStock}
                        >
                          {t.buyNow}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            {renderCatalogFooter(false)}
          </section>
        )}

        {/* CATALOG PRODUCT-NAME LIST VIEW */}
        {currentView === 'catalog-list' && (
          <section className="subview-card catalog-list-card">
            <div className="subview-header">
              <h2>{t.catalogSelectProduct}</h2>
              <button type="button" className="lavna-btn-yellow" onClick={openMainProducts}>
                <i className="fa-solid fa-grip"></i>
                <span>{t.viewWithImages}</span>
              </button>
            </div>

            <div className="catalog-list-search">
              <i className="fa-solid fa-magnifying-glass"></i>
              <input
                type="text"
                placeholder={t.searchPlaceholder}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="catalog-name-list">
              {filteredProducts.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  className="catalog-name-row"
                  onClick={() => openProductDetail(product)}
                >
                  <img src={product.image} alt={product.name} loading="lazy" />
                  <span className="catalog-name-title">{product.name}</span>
                  <span className="catalog-name-sku">{product.sku}</span>
                  <span className="catalog-name-price">
                    {product.price.toLocaleString()} {t.currency}
                  </span>
                  <i className="fa-solid fa-chevron-right catalog-name-arrow"></i>
                </button>
              ))}
            </div>
            {renderCatalogFooter(true)}
          </section>
        )}

        {/* SPECIFIC PRODUCT DETAIL PAGE */}
        {currentView === 'product' && selectedProduct && (
          <section className="subview-card product-detail-wrapper">
            {renderBreadcrumb({
              mid: { label: t.navCatalog, onClick: returnFromProductDetail },
              label: selectedProduct.name
            })}

            <div className="product-detail-layout">
              <div className="product-detail-image-frame">
                <span
                  className="product-zoom-badge"
                  title={t.zoomHint}
                >
                  <i className="fa-solid fa-magnifying-glass-plus"></i>
                </span>
                <img src={selectedProduct.image} alt={selectedProduct.name} />
              </div>

              <div className="product-detail-info">
                <h1 className="product-detail-title">{selectedProduct.name}</h1>
                <div className="product-detail-price-row">
                  <span className="product-detail-price">
                    {selectedProduct.price.toLocaleString()} {t.currency}
                  </span>
                  {selectedProduct.comparePrice > selectedProduct.price && (
                    <>
                      <span className="product-price-old">
                        {selectedProduct.comparePrice.toLocaleString()} {t.currency}
                      </span>
                      <span className="product-discount-badge">
                        -{Math.round((1 - selectedProduct.price / selectedProduct.comparePrice) * 100)}%
                      </span>
                    </>
                  )}
                </div>
                {selectedProduct.unit && (
                  <span className="product-unit-line">{t.unitPrice} {selectedProduct.unit}</span>
                )}

                <p className="product-detail-desc">{selectedProduct.description}</p>

                <ul className="product-detail-specs">
                  <li>
                    <i className="fa-solid fa-check"></i>
                    <span>
                      {t.inStock}
                    </span>
                  </li>
                  {selectedProduct.categoryName && (
                    <li>
                      <i className="fa-solid fa-tag"></i>
                      <span>{t.categoryLabel}: {selectedProduct.categoryName}</span>
                    </li>
                  )}
                  <li>
                    <i className="fa-solid fa-truck-fast"></i>
                    <span>{t.sameDayYerevan}</span>
                  </li>
                  <li>
                    <i className="fa-solid fa-shield-halved"></i>
                    <span>{t.guaranteedQuality}</span>
                  </li>
                </ul>

                <div className="product-detail-actions">
                  {(() => {
                    const cartItem = cart.find((c) => c.id === selectedProduct.id);
                    const isWishlisted = wishlist.some((w) => w.id === selectedProduct.id);
                    return (
                      <>
                        {cartItem ? (
                          <div className="product-qty-stepper product-detail-stepper">
                            <button
                              type="button"
                              onClick={() => decreaseCartQty(selectedProduct.id)}
                              aria-label="Decrease"
                            >
                              -
                            </button>
                            <span>{cartItem.qty} {t.inCartSuffix}</span>
                            <button
                              type="button"
                              onClick={() => addToCart(selectedProduct)}
                              aria-label="Increase"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className="lavna-btn-green product-detail-cart-btn"
                            onClick={() => addToCart(selectedProduct)}
                            disabled={!selectedProduct.inStock}
                          >
                            <i className="fa-solid fa-cart-shopping"></i>
                            <span>{selectedProduct.inStock ? t.addToCartLong : t.outOfStockLabel}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          className="product-buy-btn product-detail-buy-btn"
                          onClick={() => buyNow(selectedProduct)}
                          disabled={!selectedProduct.inStock}
                        >
                          {t.buyNow}
                        </button>

                        <button
                          type="button"
                          className={`product-detail-like-btn ${isWishlisted ? 'wishlisted' : ''}`}
                          onClick={() => toggleWishlist(selectedProduct)}
                        >
                          <i className={`${isWishlisted ? 'fa-solid' : 'fa-regular'} fa-heart`}></i>
                          <span>{isWishlisted ? t.liked : t.like}</span>
                        </button>
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>
            {renderCarousel(t.similarTitle)}
          </section>
        )}

        {/* Cart View */}
        {currentView === 'cart' && (
          <section className="subview-card cart-view-card">
            {renderBreadcrumb({ label: t.navCart })}
            <div className="subview-header">
              <h2>
                {t.cartTitle} ({totalCartCount})
              </h2>
              <button type="button" className="lavna-btn-yellow" onClick={openMainProducts}>
                {t.continueShopping}
              </button>
            </div>

            {cart.length === 0 ? (
              <div className="empty-state">
                <i className="fa-solid fa-cart-shopping"></i>
                <p>{t.emptyCart}</p>
                <span className="empty-subtext">{t.emptyCartSub}</span>
              </div>
            ) : (
              <div className="cart-layout">
                <div className="cart-list">
                  {cart.map((item) => (
                    <div key={item.id} className="cart-row">
                      <button
                        type="button"
                        className="cart-thumb-btn"
                        onClick={() => openProductDetail(item)}
                      >
                        <img src={item.image} alt={item.name} />
                      </button>
                      <div className="cart-row-info">
                        <span className="cart-row-sku">{item.sku}</span>
                        <h4 onClick={() => openProductDetail(item)}>{item.name}</h4>
                        <div className="cart-row-unit">
                          {t.unitPrice} {item.price.toLocaleString()} {t.currency}
                        </div>
                      </div>
                      <div className="cart-row-controls">
                        <div className="product-qty-stepper cart-stepper">
                          <button type="button" onClick={() => decreaseCartQty(item.id)}>
                            -
                          </button>
                          <span>{item.qty}</span>
                          <button type="button" onClick={() => addToCart(item)}>
                            +
                          </button>
                        </div>
                        <div className="cart-row-subtotal">
                          {(item.price * item.qty).toLocaleString()} {t.currency}
                        </div>
                        <button
                          type="button"
                          className="cart-remove-btn"
                          onClick={() => removeFromCart(item.id)}
                          aria-label={t.remove}
                          title={t.remove}
                        >
                          <i className="fa-solid fa-trash-can"></i>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <aside className="cart-checkout-card">
                  <h3>{t.orderDetailsTitle}</h3>

                  <div className="cart-form-fields">
                    <div className="cart-field">
                      <label htmlFor="order-name">{t.customerNameLabel}</label>
                      <div className="cart-input-wrap">
                        <i className="fa-regular fa-user"></i>
                        <input
                          id="order-name"
                          type="text"
                          placeholder={t.customerNamePlaceholder}
                          value={orderName || currentUser?.name || ''}
                          onChange={(e) => setOrderName(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="cart-field">
                      <label htmlFor="order-phone">{t.customerPhoneLabel}</label>
                      <div className="cart-input-wrap">
                        <i className="fa-solid fa-phone"></i>
                        <input
                          id="order-phone"
                          type="tel"
                          placeholder={t.customerPhonePlaceholder}
                          value={orderPhone || currentUser?.phone || ''}
                          onChange={(e) => setOrderPhone(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="cart-field">
                      <label htmlFor="order-address">{t.customerAddressLabel}</label>
                      <div className="cart-input-wrap">
                        <i className="fa-solid fa-location-dot"></i>
                        <input
                          id="order-address"
                          type="text"
                          placeholder={t.customerAddressPlaceholder}
                          value={orderAddress}
                          onChange={(e) => setOrderAddress(e.target.value)}
                        />
                      </div>
                    </div>

                    <div className="cart-field">
                      <label htmlFor="order-note">{t.customerNoteLabel}</label>
                      <textarea
                        id="order-note"
                        rows={2}
                        placeholder={t.customerNotePlaceholder}
                        value={orderNote}
                        onChange={(e) => setOrderNote(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="cart-totals">
                    <div className="cart-total-row">
                      <span>{t.itemsCountLabel}</span>
                      <strong>{totalCartCount}</strong>
                    </div>
                    <div className="cart-total-row">
                      <span>{t.deliveryLabel}</span>
                      <strong>{t.deliveryFreeLabel}</strong>
                    </div>
                    <div className="cart-total-row cart-grand-total">
                      <span>{t.total}</span>
                      <strong>
                        {cartTotalAmount.toLocaleString()} {t.currency}
                      </strong>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="lavna-btn-green cart-checkout-btn"
                    onClick={openCheckoutModal}
                  >
                    <i className="fa-solid fa-check"></i>
                    <span>{t.checkout}</span>
                  </button>
                </aside>
              </div>
            )}
            {cart.length > 0 && renderCarousel(t.mayLikeTitle)}
          </section>
        )}

        {/* Wishlist View */}
        {currentView === 'wishlist' && (
          <section className="subview-card">
            {renderBreadcrumb({ label: `${t.wishlistTitle} (${wishlist.length})` })}
            <div className="subview-header wishlist-header">
              <div>
                <h2>
                  {t.wishlistTitle} ({wishlist.length})
                </h2>
                <p className="subview-subtitle">{t.wishlistSubtitle}</p>
              </div>
              {wishlist.some((p) => p.inStock) && (
                <button
                  type="button"
                  className="help-banner-btn"
                  onClick={() => wishlist.filter((p) => p.inStock).forEach((p) => addToCart(p))}
                >
                  <i className="fa-solid fa-cart-shopping"></i> {t.addAllToCart}
                </button>
              )}
            </div>

            <div className="wishlist-tabs" role="tablist">
              {[
                ['all', t.wishlistTabAll, wishlist.length],
                ['in', t.wishlistTabInStock, wishlist.filter((p) => p.inStock).length],
                ['out', t.wishlistTabOut, wishlist.filter((p) => !p.inStock).length]
              ].map(([key, label, count]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={wishlistTab === key}
                  className={`wishlist-tab ${wishlistTab === key ? 'active' : ''}`}
                  onClick={() => setWishlistTab(key)}
                >
                  {label} ({count})
                </button>
              ))}
            </div>
            <label className="wishlist-sort">
              <span>{t.sortLabel}</span>
              <select value={wishlistSort} onChange={(e) => setWishlistSort(e.target.value)}>
                <option value="recent">{t.sortRecent}</option>
                <option value="price-asc">{t.sortPriceAsc}</option>
                <option value="price-desc">{t.sortPriceDesc}</option>
                <option value="name">{t.sortName}</option>
              </select>
            </label>

            {wishlist.length === 0 ? (
              <div className="empty-state">
                <i className="fa-regular fa-heart"></i>
                <p>{t.emptyWishlist}</p>
              </div>
            ) : (
              <div className="products-grid">
                {wishlistVisible.map((product) => (
                  <article key={product.id} className="product-card">
                    <div
                      className="product-image-frame"
                      onClick={() => openProductDetail(product)}
                    >
                      <span
                        className="product-zoom-badge"
                        title={t.zoomHint}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <i className="fa-solid fa-magnifying-glass-plus"></i>
                      </span>
                      <img src={product.image} alt={product.name} />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleWishlist(product);
                        }}
                        className="wishlist-heart-btn wishlisted"
                      >
                        <i className="fa-solid fa-heart"></i>
                      </button>
                    </div>
                    <div className="product-body">
                      <h3 className="product-name">{product.name}</h3>
                      <div className="product-price-row">
                        <span className="product-price">
                          {product.price.toLocaleString()} {t.currency}
                        </span>
                        {product.comparePrice > product.price && (
                          <span className="product-price-old">
                            {product.comparePrice.toLocaleString()} {t.currency}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="product-actions">
                      <button
                        type="button"
                        className="product-add-btn"
                        onClick={() => addToCart(product)}
                      >
                        <i className="fa-solid fa-cart-shopping"></i>
                        <span>{t.addToCart}</span>
                      </button>
                      <button
                        type="button"
                        className="product-buy-btn"
                        onClick={() => buyNow(product)}
                      >
                        {t.buyNow}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Auth View */}
        {currentView === 'auth' && (
          <section className="subview-card auth-box">
            <div className="subview-header">
              <h2>
                {authMode === 'register'
                  ? t.registerTitle
                  : authMode === 'forgot'
                    ? t.forgotTitle
                    : authMode === 'verify-email'
                      ? t.verifyEmailTitle
                      : t.loginTitle}
              </h2>
              <button
                type="button"
                className="filter-pill-btn"
                onClick={() => {
                  setAuthError('');
                  openMainProducts();
                }}
              >
                {t.close}
              </button>
            </div>

            {authError && (
              <div className="auth-error-banner">
                <i className="fa-solid fa-circle-exclamation"></i>
                <span>{authError}</span>
                {authError === t.unverifiedAccountError && pendingVerifyEmail && (
                  <button
                    type="button"
                    className="auth-inline-link"
                    onClick={() => {
                      setAuthError('');
                      setAuthMode('verify-email');
                    }}
                  >
                    {t.verifyEmailAction}
                  </button>
                )}
              </div>
            )}

            {(authMode === 'login' || authMode === 'register') && (
              <div className="auth-mode-tabs">
                <button
                  type="button"
                  className={`auth-mode-tab ${authMode === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthError('');
                    setAuthPassword('');
                    setAuthMode('login');
                  }}
                >
                  {t.loginTitle}
                </button>
                <button
                  type="button"
                  className={`auth-mode-tab ${authMode === 'register' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthError('');
                    setAuthPassword('');
                    setAuthMode('register');
                  }}
                >
                  {t.registerTitle}
                </button>
              </div>
            )}

            {authMode === 'verify-email' ? (
              <div className="auth-verify-box">
                <div className="auth-verify-icon">
                  <i className="fa-solid fa-envelope-circle-check"></i>
                </div>
                <p>
                  {t.verifyEmailDesc} <strong>{pendingVerifyEmail}</strong>
                </p>
                <button type="button" className="lavna-btn-green" onClick={handleResendVerification}>
                  <i className="fa-solid fa-paper-plane"></i>
                  <span>{t.resendVerificationAction}</span>
                </button>
                <button
                  type="button"
                  className="filter-pill-btn"
                  style={{ justifyContent: 'center' }}
                  onClick={handleContinueAfterRegister}
                >
                  {t.continueToAccount}
                </button>
              </div>
            ) : authMode === 'forgot' ? (
              recoveryStep === 'reset' ? (
                <form onSubmit={handleRecoveryReset} className="auth-form">
                  <div className="password-input-wrap">
                    <input
                      type={showAuthPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength={10}
                      placeholder={`${t.newPasswordInput} (${t.passwordRuleHint})`}
                      value={recoveryNewPassword}
                      onChange={(e) => setRecoveryNewPassword(e.target.value)}
                      required
                    />
                    <button
                      type="button"
                      className="password-eye-btn"
                      onClick={() => setShowAuthPassword((prev) => !prev)}
                      aria-label="Toggle password visibility"
                    >
                      <i className={`fa-regular ${showAuthPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                    </button>
                  </div>
                  <button type="submit" className="lavna-btn-green" disabled={authBusy}>
                    {t.resetPasswordBtn}
                  </button>
                  <button
                    type="button"
                    className="filter-pill-btn"
                    style={{ justifyContent: 'center' }}
                    onClick={() => {
                      setAuthError('');
                      setRecoveryToken('');
                      setRecoveryStep('request');
                      setAuthMode('login');
                    }}
                  >
                    {t.backToLogin}
                  </button>
                </form>
              ) : recoveryStep === 'sent' ? (
                <div className="auth-verify-box">
                  <div className="auth-verify-icon">
                    <i className="fa-solid fa-envelope-circle-check"></i>
                  </div>
                  <p>
                    {t.recoveryLinkSentMsg} <strong>{recoveryIdentifier}</strong>
                  </p>
                  <button
                    type="button"
                    className="filter-pill-btn"
                    style={{ justifyContent: 'center' }}
                    onClick={() => {
                      setAuthError('');
                      setRecoveryStep('request');
                      setAuthMode('login');
                    }}
                  >
                    {t.backToLogin}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleRecoveryRequest} className="auth-form">
                  <input
                    type="email"
                    autoComplete="email"
                    placeholder={t.emailInput}
                    value={recoveryIdentifier}
                    onChange={(e) => setRecoveryIdentifier(e.target.value)}
                    required
                  />
                  <button type="submit" className="lavna-btn-green" disabled={authBusy}>
                    {t.recoveryLinkBtn}
                  </button>
                  <button
                    type="button"
                    className="filter-pill-btn"
                    style={{ justifyContent: 'center' }}
                    onClick={() => {
                      setAuthError('');
                      setAuthMode('login');
                    }}
                  >
                    {t.backToLogin}
                  </button>
                </form>
              )
            ) : (
              <form
                key={authMode === 'register' ? 'register-form' : 'login-form'}
                onSubmit={handleAuthSubmit}
                className="auth-form"
                autoComplete="on"
              >
                {authMode === 'register' ? (
                  <>
                    <div className="auth-name-row">
                      <input
                        id="reg-first-name"
                        name="given-name"
                        type="text"
                        autoComplete="given-name"
                        placeholder={t.firstNameInput}
                        value={authFirstName}
                        onChange={(e) => setAuthFirstName(e.target.value)}
                        required
                      />
                      <input
                        id="reg-last-name"
                        name="family-name"
                        type="text"
                        autoComplete="family-name"
                        placeholder={t.lastNameInput}
                        value={authLastName}
                        onChange={(e) => setAuthLastName(e.target.value)}
                        required
                      />
                    </div>
                    <input
                      id="reg-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder={t.emailInput}
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      required
                    />
                    <input
                      id="reg-phone"
                      name="tel"
                      type="tel"
                      autoComplete="tel"
                      placeholder={`${t.phoneInput} (+374 ...)`}
                      value={authPhone}
                      onChange={(e) => setAuthPhone(e.target.value)}
                      required
                    />
                    <div className="password-input-wrap">
                      <input
                        id="reg-password"
                        name="new-password"
                        type={showAuthPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        minLength={10}
                        placeholder={`${t.passwordInput} (${t.passwordRuleHint})`}
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        required
                      />
                      <button
                        type="button"
                        className="password-eye-btn"
                        onClick={() => setShowAuthPassword((prev) => !prev)}
                        aria-label="Toggle password visibility"
                      >
                        <i className={`fa-regular ${showAuthPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <input
                      id="login-identifier"
                      name="username"
                      type="email"
                      autoComplete="username"
                      placeholder={t.emailInput}
                      value={authIdentifier}
                      onChange={(e) => setAuthIdentifier(e.target.value)}
                      required
                    />
                    <div className="password-input-wrap">
                      <input
                        id="login-password"
                        name="current-password"
                        type={showAuthPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder={t.passwordInput}
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        required
                      />
                      <button
                        type="button"
                        className="password-eye-btn"
                        onClick={() => setShowAuthPassword((prev) => !prev)}
                        aria-label="Toggle password visibility"
                      >
                        <i className={`fa-regular ${showAuthPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                      </button>
                    </div>
                    <button
                      type="button"
                      className="auth-forgot-btn"
                      onClick={() => {
                        setAuthError('');
                        setRecoveryStep('request');
                        setAuthMode('forgot');
                      }}
                    >
                      {t.forgotPasswordLink}
                    </button>
                  </>
                )}

                <button type="submit" className="lavna-btn-green" disabled={authBusy}>
                  {authMode === 'login' ? t.loginBtn : t.registerBtn}
                </button>
                <button
                  type="button"
                  className="filter-pill-btn"
                  style={{ justifyContent: 'center' }}
                  onClick={() => {
                    setAuthError('');
                    setAuthPassword('');
                    setAuthMode(authMode === 'login' ? 'register' : 'login');
                  }}
                >
                  {authMode === 'login' ? t.noAccount : t.hasAccount}
                </button>
              </form>
            )}
          </section>
        )}

        {/* User Profile View */}
        {currentView === 'profile' && currentUser && (
          <section className="subview-card profile-card">
            <div className="subview-header">
              <h2>{t.userProfileTitle}</h2>
              <button type="button" className="lavna-btn-yellow" onClick={openMainProducts}>
                {t.homeBtn}
              </button>
            </div>

            <div className="profile-hero">
              <div className="profile-avatar">
                <i className="fa-regular fa-user"></i>
              </div>
              <div>
                <h3 className="profile-fullname">{currentUser.name}</h3>
                <span className="profile-verified-badge">
                  <i className="fa-solid fa-circle-check"></i>
                  <span>{t.accountVerifiedBadge}</span>
                </span>
              </div>
            </div>

            <div className="profile-info-grid">
              <div className="profile-info-item">
                <span className="profile-info-label">{t.firstNameInput}</span>
                <strong>{currentUser.firstName || '—'}</strong>
              </div>
              <div className="profile-info-item">
                <span className="profile-info-label">{t.lastNameInput}</span>
                <strong>{currentUser.lastName || '—'}</strong>
              </div>
              <div className="profile-info-item">
                <span className="profile-info-label">{t.emailInput}</span>
                <strong>{currentUser.email || '—'}</strong>
              </div>
              <div className="profile-info-item">
                <span className="profile-info-label">{t.phoneInput}</span>
                <strong>{currentUser.phone || '—'}</strong>
              </div>
            </div>

            <div className="profile-actions">
              <button
                type="button"
                className="filter-pill-btn profile-logout-btn"
                onClick={handleLogout}
              >
                <i className="fa-solid fa-right-from-bracket"></i>
                <span>{t.logoutBtn}</span>
              </button>
            </div>
          </section>
        )}

        {/* About View */}
        {currentView === 'about' && (
          <section className="subview-card">
            <div className="subview-header">
              <h2>{t.aboutTitle}</h2>
              <button type="button" className="lavna-btn-yellow" onClick={openMainProducts}>
                {t.homeBtn}
              </button>
            </div>
            <p style={{ lineHeight: 1.7, color: 'var(--lavna-text-muted)', margin: 0 }}>
              {t.aboutBody}
            </p>
          </section>
        )}

        {/* Contact View */}
        {currentView === 'contact' && (
          <section className="subview-card">
            <div className="subview-header">
              <h2>{t.contactTitle}</h2>
              <button type="button" className="lavna-btn-yellow" onClick={openMainProducts}>
                {t.homeBtn}
              </button>
            </div>

            <div className="contact-grid">
              <div className="contact-info-card">
                <div className="contact-info-row">
                  <i className="fa-solid fa-location-dot"></i>
                  <div>
                    <strong>{t.addressLabel}</strong> {t.addressValue}
                  </div>
                </div>
                <div className="contact-info-row">
                  <i className="fa-solid fa-phone"></i>
                  <div>
                    <strong>{t.phoneLabel}</strong>{' '}
                    <a href="tel:+37494556867" className="contact-tel-link">
                      +374 94 55-68-67
                    </a>{' '}
                    •{' '}
                    <a href="tel:+37493311171" className="contact-tel-link">
                      +374 93 31-11-71
                    </a>
                  </div>
                </div>
                <div className="contact-info-row">
                  <i className="fa-regular fa-clock"></i>
                  <div>
                    <strong>{t.hoursLabel}</strong> {t.hoursValue}
                  </div>
                </div>

                <div className="contact-direct-calls">
                  <a href="tel:+37494556867" className="lavna-btn-green contact-call-now-btn">
                    <i className="fa-solid fa-phone-volume"></i>
                    <span>{t.callNowBtn} (+374 94 55-68-67)</span>
                  </a>
                  <a href="tel:+37493311171" className="lavna-btn-yellow contact-call-now-btn">
                    <i className="fa-solid fa-phone"></i>
                    <span>+374 93 31-11-71</span>
                  </a>
                </div>
              </div>

              <div className="contact-callback-card">
                <h3>{t.instantCallTitle}</h3>
                <p>{t.instantCallDesc}</p>

                <form
                  className="contact-callback-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = contactPhone.trim();
                    if (cleaned.length < 6) {
                      triggerToast(t.invalidPhoneToast);
                      return;
                    }
                    setCallbackConfirmedPhone(cleaned);
                    triggerToast(`${t.callbackSentToast} ${cleaned}`);
                  }}
                >
                  <label htmlFor="contact-phone-input">{t.enterPhoneLabel}</label>
                  <div className="contact-phone-input-row">
                    <div className="cart-input-wrap">
                      <i className="fa-solid fa-phone"></i>
                      <input
                        id="contact-phone-input"
                        type="tel"
                        placeholder="+374 94 00-00-00"
                        value={contactPhone}
                        onChange={(e) => setContactPhone(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="contact-callback-actions">
                    <a
                      href={
                        contactPhone.trim().length >= 6
                          ? `tel:${contactPhone.trim().replace(/[^+\d]/g, '')}`
                          : 'tel:+37494556867'
                      }
                      className="lavna-btn-green contact-call-now-btn"
                    >
                      <i className="fa-solid fa-phone-volume"></i>
                      <span>{t.callNowBtn}</span>
                    </a>
                    <button type="submit" className="lavna-btn-yellow contact-callback-btn">
                      <i className="fa-solid fa-headset"></i>
                      <span>{t.requestCallbackBtn}</span>
                    </button>
                  </div>
                </form>

                {callbackConfirmedPhone && (
                  <div className="contact-callback-success">
                    <i className="fa-solid fa-circle-check"></i>
                    <span>
                      {t.callbackConfirmedMsg} <strong>{callbackConfirmedPhone}</strong>
                    </span>
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {(currentView === 'catalog' || currentView === 'cart' || currentView === 'wishlist') && (
        <section className="help-banner">
          <span className="help-banner-icon"><i className="fa-solid fa-headset"></i></span>
          <div className="help-banner-text">
            <strong>{t.needHelpTitle}</strong>
            <span>{t.needHelpDesc}</span>
          </div>
          <a className="help-banner-btn" href="tel:+37494556867">
            <i className="fa-solid fa-phone"></i> {t.navContact}
          </a>
        </section>
      )}

      {/* 4. Footer */}
      <footer className="site-footer">
        <div className="site-footer-inner">
          <p className="footer-about">{t.footerRights}</p>
          <div className="footer-col">
            <span className="footer-col-title">{t.navHome}</span>
            <button type="button" onClick={openMainProducts}>{t.navHome}</button>
            <button type="button" onClick={() => setIsCatalogDrawerOpen(true)}>{t.navCatalog}</button>
            <button
              type="button"
              onClick={() => {
                setActiveNav('contact');
                setCurrentView('contact');
              }}
            >
              {t.navContact}
            </button>
          </div>
          <div className="footer-col">
            <span className="footer-col-title">{t.navContact}</span>
            <a href="tel:+37494556867"><img src="/figma/phone.svg" alt="" /> +374 94 55-68-67</a>
            <a href="tel:+37493311171"><img src="/figma/phone.svg" alt="" /> +374 93 31-11-71</a>
          </div>
          <div className="footer-links">
            <button
              type="button"
              onClick={() =>
                setInfoModal({
                  title: t.shippingPaymentTitle,
                  body: t.shippingPaymentBody
                })
              }
            >
              {t.shippingPaymentTitle}
            </button>
            <button
              type="button"
              onClick={() =>
                setInfoModal({
                  title: t.feedbackTitle,
                  body: `${t.phoneLabel} +374 94 55-68-67 • +374 93 31-11-71`
                })
              }
            >
              {t.feedbackTitle}
            </button>
          </div>
          <span className="footer-watermark" aria-hidden="true">LAVNA</span>
        </div>
      </footer>

      {/* Finalize Order Checkout Modal */}
      {isCheckoutModalOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCheckoutModalOpen(false);
          }}
        >
          <div className="modal-box checkout-modal-box" role="dialog" aria-label={t.checkoutModalTitle}>
            <div className="checkout-modal-header">
              <h3>{t.checkoutModalTitle}</h3>
              <button
                type="button"
                className="catalog-close-btn"
                onClick={() => setIsCheckoutModalOpen(false)}
                aria-label={t.close}
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleConfirmOrder} className="checkout-modal-form">
              <div className="checkout-method-group">
                <span className="checkout-section-label">{t.fulfillmentMethodLabel}</span>
                <div className="checkout-method-tabs">
                  <button
                    type="button"
                    className={`checkout-method-tab ${checkoutMethod === 'delivery' ? 'active' : ''}`}
                    onClick={() => setCheckoutMethod('delivery')}
                  >
                    <i className="fa-solid fa-truck-fast"></i>
                    <span>{t.deliveryOption}</span>
                  </button>
                  <button
                    type="button"
                    className={`checkout-method-tab ${checkoutMethod === 'pickup' ? 'active' : ''}`}
                    onClick={() => setCheckoutMethod('pickup')}
                  >
                    <i className="fa-solid fa-store"></i>
                    <span>{t.pickupOption}</span>
                  </button>
                </div>
              </div>

              {checkoutMethod === 'pickup' ? (
                <div className="checkout-pickup-banner">
                  <i className="fa-solid fa-location-dot"></i>
                  <div>
                    <strong>{t.pickupStoreLabel}</strong> {t.pickupStoreAddress}
                  </div>
                </div>
              ) : (
                <div className="checkout-address-block">
                  <div className="checkout-address-header">
                    <label htmlFor="checkout-address">{t.addressOrMapLabel} *</label>
                    <button
                      type="button"
                      className="checkout-map-toggle-btn"
                      onClick={() => setIsMapPickerOpen((prev) => !prev)}
                    >
                      <i className="fa-solid fa-map-location-dot"></i>
                      <span>{isMapPickerOpen ? t.hideMapPickerBtn : t.openMapPickerBtn}</span>
                    </button>
                  </div>
                  <div className="cart-input-wrap">
                    <i className="fa-solid fa-location-dot"></i>
                    <input
                      id="checkout-address"
                      type="text"
                      placeholder={t.enterAddressPlaceholder}
                      value={checkoutAddress}
                      onChange={(e) => setCheckoutAddress(e.target.value)}
                      required
                    />
                  </div>

                  {isMapPickerOpen && (
                    <div className="checkout-map-picker">
                      <p className="checkout-map-hint">{t.mapPickerHint}</p>
                      <div className="checkout-map-districts-bar">
                        {[
                          { name: 'Կենտրոն', lat: 40.1772, lng: 44.5126 },
                          { name: 'Արաբկիր', lat: 40.2036, lng: 44.5125 },
                          { name: 'Դավթաշեն', lat: 40.2194, lng: 44.4864 },
                          { name: 'Աջափնյակ', lat: 40.2008, lng: 44.4622 },
                          { name: 'Մալաթիա-Սեբաստիա', lat: 40.1745, lng: 44.4552 },
                          { name: 'Շենգավիթ', lat: 40.1496, lng: 44.4922 },
                          { name: 'Էրեբունի', lat: 40.1453, lng: 44.5356 },
                          { name: 'Նոր Նորք', lat: 40.1932, lng: 44.5635 },
                          { name: 'Ավան', lat: 40.2145, lng: 44.5681 }
                        ].map((d) => (
                          <button
                            key={d.name}
                            type="button"
                            className="checkout-map-district-pill"
                            onClick={() => {
                              mapPinRef.current = { lat: d.lat, lng: d.lng };
                              setCheckoutAddress(`Երևան, ${d.name}`);
                              if (leafletMapRef.current && leafletMarkerRef.current) {
                                leafletMapRef.current.setView([d.lat, d.lng], 15);
                                leafletMarkerRef.current.setLatLng([d.lat, d.lng]);
                              }
                            }}
                          >
                            {d.name}
                          </button>
                        ))}
                      </div>
                      <div ref={mapContainerRef} className="checkout-map-canvas" />
                    </div>
                  )}
                </div>
              )}

              <div className="checkout-fields-grid">
                <div className="cart-field">
                  <label htmlFor="checkout-fname">{t.firstNameInput} *</label>
                  <div className="cart-input-wrap">
                    <i className="fa-regular fa-user"></i>
                    <input
                      id="checkout-fname"
                      type="text"
                      placeholder={t.firstNameInput}
                      value={checkoutFirstName}
                      onChange={(e) => setCheckoutFirstName(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="cart-field">
                  <label htmlFor="checkout-lname">{t.lastNameInput} *</label>
                  <div className="cart-input-wrap">
                    <i className="fa-regular fa-user"></i>
                    <input
                      id="checkout-lname"
                      type="text"
                      placeholder={t.lastNameInput}
                      value={checkoutLastName}
                      onChange={(e) => setCheckoutLastName(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="cart-field">
                  <label htmlFor="checkout-phone">{t.phoneInput} *</label>
                  <div className="cart-input-wrap">
                    <i className="fa-solid fa-phone"></i>
                    <input
                      id="checkout-phone"
                      type="tel"
                      placeholder="+374 94 00-00-00"
                      value={checkoutPhone}
                      onChange={(e) => setCheckoutPhone(e.target.value)}
                      required
                    />
                  </div>
                </div>

                {(checkoutMethod === 'pickup' || !currentUser) && (
                  <div className="cart-field">
                    <label htmlFor="checkout-email">{t.emailInput} *</label>
                    <div className="cart-input-wrap">
                      <i className="fa-regular fa-envelope"></i>
                      <input
                        id="checkout-email"
                        type="email"
                        placeholder="example@mail.com"
                        value={checkoutEmail}
                        onChange={(e) => setCheckoutEmail(e.target.value)}
                        required
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="cart-field">
                <label htmlFor="checkout-notes">{t.additionalInfoLabel}</label>
                <textarea
                  id="checkout-notes"
                  rows={2}
                  placeholder={t.additionalInfoPlaceholder}
                  value={checkoutNotes}
                  onChange={(e) => setCheckoutNotes(e.target.value)}
                />
              </div>

              <div className="checkout-method-group">
                <span className="checkout-section-label">{t.paymentMethodLabel}</span>
                <div className="checkout-method-tabs">
                  <button
                    type="button"
                    className={`checkout-method-tab ${checkoutPaymentMethod === 'cash' ? 'active' : ''}`}
                    onClick={() => setCheckoutPaymentMethod('cash')}
                  >
                    <i className="fa-solid fa-money-bill-wave"></i>
                    <span>{t.cashPaymentOption}</span>
                  </button>
                </div>
              </div>

              <div className="checkout-cost-summary">
                <div className="cart-total-row">
                  <span>{t.orderValueLabel}</span>
                  <strong>
                    {cartTotalAmount.toLocaleString()} {t.currency}
                  </strong>
                </div>
                <div className="cart-total-row">
                  <span>{t.deliveryFeeLabel}</span>
                  <strong>
                    {deliveryFee === 0
                      ? t.freeLabel
                      : `${deliveryFee.toLocaleString()} ${t.currency}`}
                  </strong>
                </div>
                <div className="cart-total-row cart-grand-total">
                  <span>{t.totalCostLabel}</span>
                  <strong>
                    {finalOrderTotal.toLocaleString()} {t.currency}
                  </strong>
                </div>
              </div>

              <button type="submit" className="lavna-btn-green cart-checkout-btn" disabled={isSubmittingOrder}>
                <i className="fa-solid fa-check"></i>
                <span>{isSubmittingOrder ? t.loadingLabel : t.confirmOrderBtn}</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Order Confirm Modal */}
      {showOrderConfirmModal && (
        <div className="modal-backdrop">
          <div className="modal-box">
            <h3>{t.orderConfirmedTitle}</h3>
            <p>
              {t.orderConfirmedBody}{' '}
              <strong>
                {(confirmedOrderTotal || cartTotalAmount).toLocaleString()} {t.currency}
              </strong>
              .
            </p>
            {confirmedOrderNumber && (
              <p>
                {t.orderNumberLabel}: <strong>{confirmedOrderNumber}</strong>
              </p>
            )}
            <button
              type="button"
              className="lavna-btn-green"
              onClick={() => {
                setShowOrderConfirmModal(false);
                openMainProducts();
              }}
            >
              {t.backToHome}
            </button>
          </div>
        </div>
      )}

      {/* Catalog Mega Drawer */}
      {isCatalogDrawerOpen && (
        <div
          className="catalog-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsCatalogDrawerOpen(false);
          }}
        >
          <div className="catalog-drawer" role="dialog" aria-label={t.catalog}>
            <aside className="catalog-sidebar">
              <div className="catalog-sidebar-header">
                <h3>{t.catalog}</h3>
                <button
                  type="button"
                  className="catalog-close-btn"
                  onClick={() => setIsCatalogDrawerOpen(false)}
                  aria-label={t.closeCatalog}
                >
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>
              <div className="catalog-cat-list">
                <button
                  type="button"
                  className={`catalog-cat-btn ${activeCatalogCatId === 'all' ? 'active' : ''}`}
                  onMouseEnter={() => setActiveCatalogCatId('all')}
                  onFocus={() => setActiveCatalogCatId('all')}
                  onClick={() => {
                    resetFilters();
                    setIsCatalogDrawerOpen(false);
                    openMainProducts();
                  }}
                >
                  <span>{t.viewAllProducts}</span>
                  <i className="fa-solid fa-chevron-right"></i>
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.slug}
                    type="button"
                    className={`catalog-cat-btn ${activeCatalogCatId === cat.slug ? 'active' : ''}`}
                    onMouseEnter={() => setActiveCatalogCatId(cat.slug)}
                    onFocus={() => setActiveCatalogCatId(cat.slug)}
                    onClick={() => selectCategory(cat.slug)}
                  >
                    <span>
                      {cat.name} ({cat.count})
                    </span>
                    <i className="fa-solid fa-chevron-right"></i>
                  </button>
                ))}
              </div>
            </aside>

            <div className="catalog-sub-panel">
              {(() => {
                const activeCat = categories.find((c) => c.slug === activeCatalogCatId);
                return (
                  <>
                    <div className="catalog-sub-header">
                      <h3>{activeCat ? activeCat.name : t.catalog}</h3>
                      <button
                        type="button"
                        className="catalog-view-all-link"
                        onClick={() => {
                          if (activeCat) {
                            selectCategory(activeCat.slug);
                          } else {
                            setIsCatalogDrawerOpen(false);
                            resetFilters();
                            openMainProducts();
                          }
                        }}
                      >
                        {t.viewAllProducts}
                      </button>
                    </div>
                    <div className="catalog-sub-grid">
                      {activeCat
                        ? drawerPreview.map((product) => (
                            <button
                              key={product.id}
                              type="button"
                              className="catalog-sub-item"
                              onClick={() => {
                                setIsCatalogDrawerOpen(false);
                                openProductDetail(product);
                              }}
                            >
                              {product.name}
                            </button>
                          ))
                        : categories.map((cat) => (
                            <button
                              key={cat.slug}
                              type="button"
                              className="catalog-sub-item"
                              onClick={() => selectCategory(cat.slug)}
                            >
                              {cat.name}
                            </button>
                          ))}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Info Modal */}
      {infoModal && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setInfoModal(null);
          }}
        >
          <div className="modal-box">
            <h3>{infoModal.title}</h3>
            <p style={{ color: 'var(--lavna-text-muted)', lineHeight: 1.5 }}>
              {infoModal.body}
            </p>
            <button
              type="button"
              className="lavna-btn-green"
              onClick={() => setInfoModal(null)}
            >
              {t.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
