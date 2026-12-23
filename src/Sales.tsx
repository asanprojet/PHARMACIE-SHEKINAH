import { useEffect, useState } from 'react';
import {
  ShoppingCart,
  Search,
  Trash2,
  Plus,
  Minus,
  Receipt,
  User,
  Barcode,
  Printer,
  X,
  ShieldAlert,
} from 'lucide-react';
import { seedDatabase } from './seedDatabase';
import Modal from './Modal';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import {
  createErpDoc,
  getErpSettingsDoc,
  incrementErpDocField,
  subscribeCollection,
} from './lib/erpDb';
import ReportExportMenu from './components/ReportExportMenu';
import { buildSingleInvoiceReport } from './lib/reportExport';

export default function Sales() {
  const { authReady, currentUser } = useAuth();
  const { showToast } = useToast();

  const [products, setProducts] = useState<any[]>([]);
  const [cart, setCart] = useState<any[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [clientType, setClientType] = useState('CLIENT COMPTOIR / ANONYME');
  const [currency, setCurrency] = useState<'USD' | 'CDF'>('USD');
  const [paymentMethod, setPaymentMethod] = useState<'ESPECES' | 'AIRTEL' | 'ORANGE' | 'MPESA' | 'CARTE'>('ESPECES');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [amountReceived, setAmountReceived] = useState<string>('');
  const [splitMode, setSplitMode] = useState<boolean>(false);
  const [splitCashUSD, setSplitCashUSD] = useState<string>('');
  const [splitCashCDF, setSplitCashCDF] = useState<string>('');
  const [splitMobileUSD, setSplitMobileUSD] = useState<string>('');
  const [splitMobileProvider, setSplitMobileProvider] = useState<'MPESA' | 'AIRTEL' | 'ORANGE'>('MPESA');
  const [siteId] = useState('site1');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [lastTicket, setLastTicket] = useState<any | null>(null);
  const [isReceiptModalOpen, setIsReceiptModalOpen] = useState<boolean>(false);
  const [exchangeRate, setExchangeRate] = useState<number>(2230);
  const [mobilePane, setMobilePane] = useState<'catalog' | 'split' | 'cart'>('split');
  const [patients, setPatients] = useState<any[]>([]);
  const [clinicalRules, setClinicalRules] = useState<any[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');

  useEffect(() => {
    if (!authReady || !currentUser) return;

    const unsubscribe = subscribeCollection(
      siteId,
      'inventory',
      (data) => setProducts(data),
      (error) => {
        console.error('Sales inventory snapshot error:', error);
        showToast(formatReadableError(error), 'error');
      }
    );

    const unsubPatients = subscribeCollection(siteId, 'patients', setPatients, () => {});
    const unsubRules = subscribeCollection(siteId, 'clinical_rules', setClinicalRules, () => {});

    getErpSettingsDoc()
      .then((cfg) => {
        if (cfg?.financial?.exchangeRateUSDToCDF) {
          setExchangeRate(Number(cfg.financial.exchangeRateUSDToCDF) || 2230);
        }
      })
      .catch(() => {});

    return () => {
      unsubscribe();
      unsubPatients();
      unsubRules();
    };
  }, [siteId, authReady, currentUser, showToast]);

  const addToCart = (product: any) => {
    const availableStock = Number(product.stockLevel) || 0;
    if (availableStock <= 0) {
      showToast(`"${product.name}" est en rupture de stock.`, 'error');
      return;
    }

    const existingIndex = cart.findIndex((item) => item.id === product.id);
    if (existingIndex > -1) {
      if (cart[existingIndex].qty >= availableStock) {
        showToast(`Stock maximum atteint (${availableStock} unités).`, 'info');
        return;
      }
      const updated = [...cart];
      updated[existingIndex].qty += 1;
      setCart(updated);
    } else {
      setCart([
        ...cart,
        {
          id: product.id,
          code: product.code || 'MED-00',
          name: product.name || 'Médicament',
          brand: product.brand || 'Générique',
          category: product.category || 'Pharmacie',
          price: Number(product.price) || 0,
          stockLevel: availableStock,
          qty: 1,
        },
      ]);
    }
  };

  const handleBarcodeScan = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = barcodeInput.trim().toLowerCase();
    if (!code) return;
    const match = products.find(
      (p) =>
        p.barcode?.toLowerCase() === code ||
        p.code?.toLowerCase() === code
    );
    if (match) {
      addToCart(match);
      setBarcodeInput('');
      showToast(`${match.name} ajouté au panier.`);
    } else {
      showToast(`Aucun médicament trouvé pour le code "${barcodeInput}".`, 'error');
    }
  };

  const updateCartQty = (id: string, delta: number) => {
    const prod = products.find((p) => p.id === id);
    const maxStock = Number(prod?.stockLevel ?? 999);
    const updated = cart
      .map((item) => {
        if (item.id === id) {
          const newQty = item.qty + delta;
          if (newQty > maxStock) {
            showToast(`Stock disponible limité à ${maxStock} unités.`, 'info');
            return item;
          }
          return newQty > 0 ? { ...item, qty: newQty } : null;
        }
        return item;
      })
      .filter(Boolean);
    setCart(updated as any[]);
  };

  const removeFromCart = (id: string) => {
    setCart(cart.filter((item) => item.id !== id));
  };

  const clearCart = () => setCart([]);

  // Robust Numeric Financial Calculations
  const rawTotalUSD = cart.reduce((sum, item) => {
    const pPrice = Number(item.price) || 0;
    const pQty = Number(item.qty) || 1;
    return sum + pPrice * pQty;
  }, 0);

  const safeDiscount = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  const discountAmountUSD = (rawTotalUSD * safeDiscount) / 100;
  const netTotalUSD = Math.max(0, rawTotalUSD - discountAmountUSD);
  const netTotalCDF = Math.round(netTotalUSD * exchangeRate);

  const parsedSplitCashUSD = Math.max(0, parseFloat(splitCashUSD) || 0);
  const parsedSplitCashCDF = Math.max(0, parseFloat(splitCashCDF) || 0);
  const parsedSplitMobileUSD = Math.max(0, parseFloat(splitMobileUSD) || 0);
  const splitPaidTotalUSD =
    parsedSplitCashUSD + parsedSplitMobileUSD + parsedSplitCashCDF / Math.max(1, exchangeRate);
  const splitRemainingUSD = Math.max(0, netTotalUSD - splitPaidTotalUSD);
  const splitChangeUSD = Math.max(0, splitPaidTotalUSD - netTotalUSD);
  const splitChangeCDF = Math.round(splitChangeUSD * exchangeRate);
  const isCreditSale = clientType.includes('CREDIT') || clientType.includes('ASSURANCE');

  const parsedReceived =
    parseFloat(amountReceived) || (currency === 'USD' ? netTotalUSD : netTotalCDF);
  const changeGiven = splitMode
    ? splitChangeUSD
    : currency === 'USD'
    ? Math.max(0, parsedReceived - netTotalUSD)
    : Math.max(0, parsedReceived - netTotalCDF);

  const finalizeSale = async () => {
    if (cart.length === 0 || isProcessing) return;
    if (!currentUser) {
      showToast('Session opérateur requise pour valider une vente.', 'error');
      return;
    }
    if (splitMode && !isCreditSale && splitPaidTotalUSD + 0.01 < netTotalUSD) {
      showToast(
        `Paiement mixte insuffisant : reste $ ${splitRemainingUSD.toFixed(2)} (${Math.round(
          splitRemainingUSD * exchangeRate
        ).toLocaleString()} FC) à encaisser.`,
        'error'
      );
      return;
    }

    setIsProcessing(true);

    try {
      const ticketId = `TCK-${Date.now().toString().slice(-6)}`;
      const cashierName =
        currentUser.displayName || currentUser.email || 'Caissier Titulaire';
      const nowIso = new Date().toISOString();

      const effectivePaymentMethod = splitMode ? 'MIXTE' : paymentMethod;
      const paymentBreakdown = splitMode
        ? {
            cashUSD: Number(parsedSplitCashUSD.toFixed(2)),
            cashCDF: Math.round(parsedSplitCashCDF),
            mobileUSD: Number(parsedSplitMobileUSD.toFixed(2)),
            mobileProvider: parsedSplitMobileUSD > 0 ? splitMobileProvider : null,
            exchangeRate,
            totalPaidUSD: Number(splitPaidTotalUSD.toFixed(2)),
            changeUSD: Number(splitChangeUSD.toFixed(2)),
          }
        : null;

      for (const item of cart) {
        const itemPrice = Number(item.price) || 0;
        const itemQty = Number(item.qty) || 1;
        const lineSubtotal = itemPrice * itemQty;
        const lineDiscounted = lineSubtotal * (1 - safeDiscount / 100);

        await createErpDoc(siteId, 'sales', {
          ticketId,
          productId: item.id,
          productCode: item.code || '',
          name: item.name,
          quantity: itemQty,
          unitPriceUSD: itemPrice,
          discountPercent: safeDiscount,
          totalUSD: Number(lineDiscounted.toFixed(2)),
          paymentMethod: effectivePaymentMethod,
          ...(paymentBreakdown ? { paymentBreakdown } : {}),
          currency,
          client: clientType,
          cashier: cashierName,
          timestamp: nowIso,
        });

        await incrementErpDocField(siteId, 'inventory', item.id, 'stockLevel', -itemQty);
      }

      if (isCreditSale) {
        await createErpDoc(siteId, 'credits', {
          code: `CRD-${Date.now().toString().slice(-6)}`,
          clientName: clientType,
          amountUSD: Number(netTotalUSD.toFixed(2)),
          amountCDF: netTotalCDF,
          status: 'EN_ATTENTE',
          dueDate: new Date(Date.now() + 30 * 24 * 3600 * 1000)
            .toISOString()
            .split('T')[0],
          reason: `Facture Caisse ${ticketId}`,
          createdAt: nowIso,
        });
      }

      const breakdownAudit = paymentBreakdown
        ? ` [USD: $${paymentBreakdown.cashUSD}, CDF: ${paymentBreakdown.cashCDF.toLocaleString()} FC${
            paymentBreakdown.mobileUSD > 0
              ? `, ${paymentBreakdown.mobileProvider}: $${paymentBreakdown.mobileUSD}`
              : ''
          }]`
        : '';

      await createErpDoc(siteId, 'auditlogs', {
        userId: currentUser.email || cashierName,
        action: `Vente ${ticketId} : ${cart.length} ligne(s) pour $${netTotalUSD.toFixed(
          2
        )} (${netTotalCDF.toLocaleString()} FC) en ${effectivePaymentMethod}${breakdownAudit}`,
        timestamp: nowIso,
      });

      const receiptRecord = {
        id: ticketId,
        items: [...cart],
        rawTotalUSD,
        discountPercent: safeDiscount,
        totalUSD: netTotalUSD,
        totalCDF: netTotalCDF,
        paymentMethod: effectivePaymentMethod,
        paymentBreakdown,
        currency,
        client: clientType,
        cashier: cashierName,
        received: splitMode ? splitPaidTotalUSD : parsedReceived,
        change: changeGiven,
        date: new Date().toLocaleString(),
      };

      setLastTicket(receiptRecord);
      setIsReceiptModalOpen(true);
      setCart([]);
      setAmountReceived('');
      setSplitCashUSD('');
      setSplitCashCDF('');
      setSplitMobileUSD('');
      setDiscountPercent(0);
      showToast(`Vente ${ticketId} enregistrée et stocks mis à jour.`);
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSeed = async () => {
    try {
      await seedDatabase(siteId);
      showToast('Catalogue de démonstration chargé.');
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    }
  };

  const filtered = products.filter(
    (p) =>
      p.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.code?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      p.barcode?.includes(searchTerm)
  );

  const totalCartItems = cart.reduce((a, b) => a + (Number(b.qty) || 0), 0);
  const showCatalog = mobilePane === 'catalog' || mobilePane === 'split';
  const showCart = mobilePane === 'cart' || mobilePane === 'split';

  const selectedPatient = patients.find((pt) => pt.id === selectedPatientId) || null;

  const clinicalAlerts = (() => {
    if (cart.length === 0) return [];
    const alerts: Array<{ severity: 'CONTRE_INDICATION' | 'PRECAUTION'; message: string }> = [];
    const cartText = cart.map((c) => `${c.name || ''} ${c.category || ''} ${c.brand || ''}`.toLowerCase());

    // 1. Check selected patient's recorded allergies against cart products & rules
    const rawAllergies = String(selectedPatient?.allergies || '').trim();
    if (rawAllergies && rawAllergies.toLowerCase() !== 'aucune' && rawAllergies.toLowerCase() !== 'ras') {
      const tokens = rawAllergies
        .toLowerCase()
        .split(/[,;/\s]+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3);

      for (const item of cart) {
        const itemLabel = `${item.name || ''} ${item.category || ''} ${item.brand || ''}`.toLowerCase();
        for (const tok of tokens) {
          if (itemLabel.includes(tok)) {
            alerts.push({
              severity: 'CONTRE_INDICATION',
              message: `Allergie patient (« ${selectedPatient.allergies} ») détectée pour « ${item.name} ».`,
            });
          }
        }
      }
    }

    // 2. Check active clinical_rules (drug-drug in cart OR drug-allergy with selectedPatient)
    for (const rule of clinicalRules) {
      if (rule.active === false) continue;
      const a = String(rule.substanceA || '').trim().toLowerCase();
      const b = String(rule.substanceBOrAllergy || '').trim().toLowerCase();
      if (!a || !b) continue;

      const hasA = cartText.some((txt) => txt.includes(a));
      const hasB = cartText.some((txt) => txt.includes(b));
      const allergyText = rawAllergies.toLowerCase();

      if (hasA && hasB) {
        alerts.push({
          severity: rule.severity === 'PRECAUTION' ? 'PRECAUTION' : 'CONTRE_INDICATION',
          message: `Interaction ${rule.substanceA} + ${rule.substanceBOrAllergy} : ${rule.advice}`,
        });
      } else if (
        allergyText &&
        ((hasA && allergyText.includes(b)) || (hasB && allergyText.includes(a)))
      ) {
        alerts.push({
          severity: rule.severity === 'PRECAUTION' ? 'PRECAUTION' : 'CONTRE_INDICATION',
          message: `Risque allergique (${rule.substanceA} / ${rule.substanceBOrAllergy}) : ${rule.advice}`,
        });
      }
    }

    return alerts;
  })();

  return (
    <div className="flex flex-col lg:flex-row min-h-full lg:h-full bg-[#070b14] text-slate-100 font-sans select-none">
      {/* Mobile / Portrait-Tablet Segmented Switcher (< lg) */}
      <div className="lg:hidden sticky top-0 z-20 bg-[#090d18]/95 backdrop-blur border-b border-slate-800 px-3 py-2 shrink-0">
        <div className="grid grid-cols-3 gap-1 bg-[#0d1322] p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => setMobilePane('catalog')}
            className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
              mobilePane === 'catalog'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Barcode size={13} className="shrink-0" />
            <span>Articles ({filtered.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('split')}
            className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
              mobilePane === 'split'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <span>Articles + Panier</span>
          </button>
          <button
            type="button"
            onClick={() => setMobilePane('cart')}
            className={`min-h-[36px] px-2 py-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap tabular-nums ${
              mobilePane === 'cart'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <ShoppingCart size={13} className="shrink-0" />
            <span>Panier ({totalCartItems})</span>
          </button>
        </div>
      </div>

      {/* Left Column: Product Selection Grid */}
      <div
        className={`${
          showCatalog ? 'flex' : 'hidden lg:flex'
        } flex-1 flex-col p-3 sm:p-4 lg:p-5 lg:border-r border-slate-800/80 lg:overflow-y-auto min-w-0 ${
          mobilePane === 'split' ? 'max-h-[46dvh] min-h-[210px] overflow-y-auto border-b border-slate-800 lg:max-h-none lg:min-h-0 lg:border-b-0' : ''
        }`}
      >
        <div className="grid grid-cols-2 gap-2 sm:gap-3 mb-3 sm:mb-4 shrink-0">
          <div className="flex items-center bg-[#0d1322] border border-slate-800 rounded-xl px-2.5 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[44px] focus-within:border-blue-500 min-w-0">
            <Barcode size={16} className="text-slate-400 mr-2 shrink-0" />
            <input
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              onKeyDown={handleBarcodeScan}
              placeholder="Code-barres..."
              className="bg-transparent text-xs sm:text-sm w-full text-slate-100 focus:outline-none placeholder-slate-500 font-mono min-w-0"
            />
          </div>
          <div className="flex items-center bg-[#0d1322] border border-slate-800 rounded-xl px-2.5 sm:px-3.5 py-2 min-h-[40px] sm:min-h-[44px] focus-within:border-blue-500 min-w-0">
            <Search size={16} className="text-slate-400 mr-2 shrink-0" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Rechercher..."
              className="bg-transparent text-xs sm:text-sm w-full text-slate-100 focus:outline-none placeholder-slate-500 min-w-0"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                className="text-slate-400 hover:text-white cursor-pointer p-1 shrink-0"
                aria-label="Effacer recherche"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 lg:grid-cols-2 2xl:grid-cols-3 gap-2.5 sm:gap-3.5 flex-1 content-start">
          {filtered.length === 0 ? (
            <div className="col-span-full py-8 sm:py-16 text-center text-slate-500">
              <p className="font-semibold text-slate-400 text-xs sm:text-sm">Aucun produit disponible</p>
              <button
                type="button"
                onClick={handleSeed}
                className="mt-3 text-xs px-3.5 py-2 min-h-[38px] bg-blue-600/30 text-blue-400 border border-blue-500/40 rounded-lg hover:bg-blue-600/50 cursor-pointer"
              >
                Générer les 12 médicaments de démonstration
              </button>
            </div>
          ) : (
            filtered.map((p) => {
              const stock = Number(p.stockLevel) || 0;
              const isRupture = stock <= 0;
              const isAlerte = stock > 0 && stock < (Number(p.minStock) || 5);
              const priceUSD = Number(p.price) || 0;

              return (
                <div
                  key={p.id}
                  className={`bg-[#0c1222] border rounded-xl p-3 sm:p-4 flex flex-col justify-between transition-all min-w-0 ${
                    isRupture
                      ? 'border-rose-900/40 opacity-75'
                      : 'border-slate-800/90 hover:border-slate-700 hover:shadow-lg'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center justify-between gap-1 mb-1.5 sm:mb-2">
                      <span className="font-mono text-[10px] sm:text-[11px] font-bold text-slate-400 bg-slate-900 px-1.5 sm:px-2 py-0.5 rounded border border-slate-800 truncate">
                        {p.code || 'MED-00'}
                      </span>
                      {isRupture ? (
                        <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20 shrink-0">
                          RUPTURE
                        </span>
                      ) : isAlerte ? (
                        <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20 shrink-0 tabular-nums">
                          ALERTE ({stock})
                        </span>
                      ) : (
                        <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 shrink-0 tabular-nums">
                          STK: {stock}
                        </span>
                      )}
                    </div>

                    <h3 className="font-bold text-xs sm:text-sm text-white line-clamp-1 leading-snug">{p.name}</h3>
                    <div className="text-[10px] sm:text-[11px] text-slate-400 line-clamp-1 mt-0.5">
                      {p.brand || 'Sanofi'} · {p.category || 'Antalgique'}
                    </div>
                  </div>

                  <div className="flex items-end justify-between mt-2.5 sm:mt-3 pt-2.5 sm:pt-3 border-t border-slate-800/60 gap-1.5">
                    <div className="tabular-nums min-w-0">
                      <div className="text-sm sm:text-base font-mono font-bold text-blue-400 leading-tight">
                        $ {priceUSD.toFixed(2)}
                      </div>
                      <div className="text-[9px] sm:text-[10px] font-mono text-slate-500 truncate">
                        {Math.round(priceUSD * exchangeRate).toLocaleString()} FC
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => addToCart(p)}
                      disabled={isRupture}
                      className="px-2.5 sm:px-3.5 py-1.5 sm:py-2 min-h-[36px] text-[11px] sm:text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-600 text-white transition-colors cursor-pointer flex items-center gap-1 shadow-sm shrink-0"
                    >
                      <Plus size={13} /> Ajouter
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Floating Quick Cart Bar when browsing full-screen Articles on < lg */}
        {mobilePane === 'catalog' && cart.length > 0 && (
          <div className="lg:hidden sticky bottom-2 mt-3 z-10">
            <button
              type="button"
              onClick={() => setMobilePane('cart')}
              className="w-full min-h-[46px] px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl shadow-xl shadow-blue-950/60 border border-blue-400/30 flex items-center justify-between gap-2 text-xs font-bold cursor-pointer tabular-nums"
            >
              <span className="flex items-center gap-2">
                <ShoppingCart size={16} />
                <span>{totalCartItems} article(s) au panier</span>
              </span>
              <span className="flex items-center gap-1.5 bg-blue-700/80 px-2.5 py-1 rounded-lg">
                <span>$ {netTotalUSD.toFixed(2)}</span>
                <span>· Encaisser →</span>
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Right Column: POS Cart & Checkout Panel */}
      <div
        className={`${
          showCart ? 'flex' : 'hidden lg:flex'
        } w-full lg:w-[380px] xl:w-[430px] bg-[#090d18] flex-col p-3.5 sm:p-4 lg:p-5 lg:border-l border-slate-800/80 lg:overflow-y-auto shrink-0`}
      >
        <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2 text-sm font-bold text-white tabular-nums min-w-0">
            <ShoppingCart size={16} className="text-blue-400 shrink-0" />
            <span className="truncate">PANIER ({totalCartItems} ARTICLE{totalCartItems > 1 ? 'S' : ''})</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {mobilePane === 'cart' && (
              <button
                type="button"
                onClick={() => setMobilePane('split')}
                className="lg:hidden text-[11px] font-semibold text-blue-400 hover:text-blue-300 bg-blue-500/10 border border-blue-500/30 px-2.5 py-1 min-h-[32px] rounded-lg cursor-pointer"
              >
                + Articles
              </button>
            )}
            {cart.length > 0 && (
              <button
                type="button"
                onClick={clearCart}
                className="text-[11px] text-slate-400 hover:text-rose-400 transition-colors flex items-center gap-1 cursor-pointer min-h-[32px] px-2 rounded-lg hover:bg-slate-800/60"
              >
                <Trash2 size={13} /> Vider
              </button>
            )}
          </div>
        </div>

        {/* Cart Items Displayed Immediately */}
        <div className="lg:flex-1 lg:overflow-y-auto space-y-2 mb-3.5 lg:pr-1 min-h-[110px] lg:max-h-[320px]">
          {cart.length === 0 ? (
            <div className="flex flex-col items-center justify-center text-slate-500 py-6 bg-[#0d1322]/50 border border-dashed border-slate-800 rounded-xl">
              <ShoppingCart size={28} className="text-slate-700 mb-1.5 stroke-1" />
              <p className="text-xs font-medium text-slate-400">Le panier est vide.</p>
              <p className="text-[11px] text-slate-500 text-center px-3">
                Sélectionnez « Ajouter » sur un article pour commencer
              </p>
            </div>
          ) : (
            cart.map((item) => {
              const itemPrice = Number(item.price) || 0;
              const itemQty = Number(item.qty) || 1;
              const lineTotal = itemPrice * itemQty;

              return (
                <div
                  key={item.id}
                  className="bg-[#0d1424] border border-slate-800/80 rounded-xl p-2.5 sm:p-3 flex items-center justify-between text-xs gap-2"
                >
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-white line-clamp-1">{item.name}</div>
                    <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                      $ {itemPrice.toFixed(2)} × {itemQty} ={' '}
                      <span className="text-blue-400 font-bold">$ {lineTotal.toFixed(2)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.id, -1)}
                      className="w-8 h-8 min-w-[32px] min-h-[32px] rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 cursor-pointer"
                      aria-label="Diminuer quantité"
                    >
                      <Minus size={13} />
                    </button>
                    <span className="w-6 text-center font-mono font-bold text-white text-xs tabular-nums">{itemQty}</span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.id, 1)}
                      className="w-8 h-8 min-w-[32px] min-h-[32px] rounded-lg bg-slate-800 hover:bg-slate-700 flex items-center justify-center text-slate-300 cursor-pointer"
                      aria-label="Augmenter quantité"
                    >
                      <Plus size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFromCart(item.id)}
                      className="ml-0.5 text-slate-500 hover:text-rose-400 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg hover:bg-slate-800/60 cursor-pointer"
                      aria-label="Retirer du panier"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="mb-3 space-y-2">
          <span className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
            PATIENT / CLIENT COMPTOIR
          </span>
          <div className="flex items-center bg-[#0d1322] border border-slate-800 rounded-xl px-3 min-h-[40px] text-xs font-medium text-slate-200">
            <User size={15} className="text-slate-400 mr-2 shrink-0" />
            <select
              value={selectedPatientId ? `PATIENT:${selectedPatientId}` : clientType}
              onChange={(e) => {
                const val = e.target.value;
                if (val.startsWith('PATIENT:')) {
                  const pId = val.replace('PATIENT:', '');
                  const pt = patients.find((x) => x.id === pId);
                  setSelectedPatientId(pId);
                  if (pt) {
                    const ins = pt.insuranceName ? ` (${pt.insuranceName} ${pt.insuranceRate || 0}%)` : '';
                    setClientType(`${pt.fullName}${ins}`);
                  }
                } else {
                  setSelectedPatientId('');
                  setClientType(val);
                }
              }}
              className="bg-transparent w-full py-2 text-slate-200 focus:outline-none cursor-pointer min-w-0"
            >
              <option value="CLIENT COMPTOIR / ANONYME">CLIENT COMPTOIR (Espèces / Direct)</option>
              <option value="ASSURANCE ASCOMA (80% PRIS EN CHARGE)">ASSURANCE ASCOMA (80%)</option>
              <option value="ENTREPRISE CONVENTIONNÉE (CREDIT)">ENTREPRISE MINIÈRE (Crédit)</option>
              <option value="PATIENT CHRONIQUE (FIDÉLITÉ GOLD)">PATIENT CHRONIQUE (Fidélité)</option>
              {patients.length > 0 && (
                <optgroup label="Dossiers Patients Enregistrés">
                  {patients.map((pt) => (
                    <option key={pt.id} value={`PATIENT:${pt.id}`}>
                      {pt.fullName} {pt.allergies && pt.allergies !== 'Aucune' ? `⚠ Allergies: ${pt.allergies}` : ''}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
          {selectedPatient && selectedPatient.allergies && selectedPatient.allergies !== 'Aucune' && (
            <div className="text-[11px] px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 flex items-center gap-1.5">
              <ShieldAlert size={13} className="shrink-0" />
              <span className="truncate">
                Allergie(s) dossier : <strong>{selectedPatient.allergies}</strong>
              </span>
            </div>
          )}
        </div>

        <div className="space-y-3 pt-3 border-t border-slate-800/90 text-xs">
          <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
            <div>
              <span className="block text-[10px] font-bold text-slate-500 uppercase mb-1">DEVISE VENTE</span>
              <div className="flex bg-[#0d1322] border border-slate-800 rounded-lg p-1 min-h-[40px]">
                <button
                  type="button"
                  onClick={() => setCurrency('USD')}
                  className={`flex-1 py-1.5 text-[11px] font-bold rounded cursor-pointer ${
                    currency === 'USD' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  USD ($)
                </button>
                <button
                  type="button"
                  onClick={() => setCurrency('CDF')}
                  className={`flex-1 py-1.5 text-[11px] font-bold rounded cursor-pointer ${
                    currency === 'CDF' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  CDF (FC)
                </button>
              </div>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase">MODE DE PAIEMENT</span>
                <button
                  type="button"
                  onClick={() => setSplitMode((v) => !v)}
                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded border cursor-pointer ${
                    splitMode
                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                  }`}
                >
                  {splitMode ? 'Mixte actif' : '+ Mixte'}
                </button>
              </div>
              {splitMode ? (
                <div className="min-h-[40px] px-2.5 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold flex items-center">
                  USD + CDF / Mobile
                </div>
              ) : (
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as any)}
                  className="w-full min-h-[40px] bg-[#0d1322] border border-slate-800 rounded-lg py-2 px-2.5 text-[11px] font-semibold text-slate-200 focus:outline-none cursor-pointer"
                >
                  <option value="ESPECES">Espèces (Cash)</option>
                  <option value="AIRTEL">Airtel Money</option>
                  <option value="ORANGE">Orange Money</option>
                  <option value="MPESA">M-Pesa</option>
                  <option value="CARTE">Visa / Mastercard</option>
                </select>
              )}
            </div>
          </div>

          {splitMode ? (
            <div className="p-2.5 rounded-xl bg-[#0d1322] border border-slate-800 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-0.5">
                    Espèces USD ($)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={splitCashUSD}
                    onChange={(e) => setSplitCashUSD(e.target.value)}
                    className="w-full min-h-[36px] bg-[#070b14] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex justify-between items-center mb-0.5">
                    <label className="text-[10px] font-bold text-slate-400">Espèces CDF (FC)</label>
                    <button
                      type="button"
                      onClick={() =>
                        setSplitCashCDF(
                          String(Math.round(Math.max(0, netTotalUSD - parsedSplitCashUSD - parsedSplitMobileUSD) * exchangeRate))
                        )
                      }
                      className="text-[9px] text-blue-400 hover:underline cursor-pointer"
                    >
                      Reste
                    </button>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    placeholder="0"
                    value={splitCashCDF}
                    onChange={(e) => setSplitCashCDF(e.target.value)}
                    className="w-full min-h-[36px] bg-[#070b14] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-0.5">
                    Opérateur Mobile
                  </label>
                  <select
                    value={splitMobileProvider}
                    onChange={(e) => setSplitMobileProvider(e.target.value as any)}
                    className="w-full min-h-[36px] bg-[#070b14] border border-slate-700 rounded-lg px-2 py-1.5 text-[11px] text-slate-200 focus:outline-none"
                  >
                    <option value="MPESA">M-Pesa</option>
                    <option value="AIRTEL">Airtel Money</option>
                    <option value="ORANGE">Orange Money</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 mb-0.5">
                    Mobile Money (USD)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={splitMobileUSD}
                    onChange={(e) => setSplitMobileUSD(e.target.value)}
                    className="w-full min-h-[36px] bg-[#070b14] border border-slate-700 rounded-lg px-2.5 py-1.5 text-white font-mono text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
              <div className="flex justify-between items-center text-[11px] font-mono tabular-nums pt-1 border-t border-slate-800/80">
                <span className="text-slate-400">
                  Total saisi : <strong className="text-white">$ {splitPaidTotalUSD.toFixed(2)}</strong>
                </span>
                {splitRemainingUSD > 0.01 ? (
                  <span className="font-bold text-amber-400">
                    Reste : $ {splitRemainingUSD.toFixed(2)}
                  </span>
                ) : (
                  <span className="font-bold text-emerald-400">
                    Monnaie : {splitChangeCDF.toLocaleString()} FC
                  </span>
                )}
              </div>
              <div>
                <span className="block text-[10px] font-bold text-slate-500 uppercase mb-1">REMISE (%)</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={discountPercent}
                  onChange={(e) =>
                    setDiscountPercent(Math.min(100, Math.max(0, parseInt(e.target.value, 10) || 0)))
                  }
                  className="w-full min-h-[36px] bg-[#070b14] border border-slate-700 rounded-lg py-1.5 px-2.5 text-white font-mono text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2">
                <div>
                  <span className="block text-[10px] font-bold text-slate-500 uppercase mb-1">REMISE (%)</span>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={discountPercent}
                    onChange={(e) =>
                      setDiscountPercent(Math.min(100, Math.max(0, parseInt(e.target.value, 10) || 0)))
                    }
                    className="w-full min-h-[40px] bg-[#0d1322] border border-slate-800 rounded-lg py-2 px-3 text-white font-mono text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <span className="text-[10px] font-bold text-slate-500 uppercase">MONTANT REÇU</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAmountReceived(String(currency === 'USD' ? netTotalUSD.toFixed(2) : netTotalCDF))
                      }
                      className="text-[10px] text-blue-400 hover:underline cursor-pointer"
                    >
                      [Exact]
                    </button>
                  </div>
                  <input
                    type="number"
                    placeholder={String(currency === 'USD' ? netTotalUSD.toFixed(2) : netTotalCDF)}
                    value={amountReceived}
                    onChange={(e) => setAmountReceived(e.target.value)}
                    className="w-full min-h-[40px] bg-[#0d1322] border border-slate-800 rounded-lg py-2 px-3 text-white font-mono text-xs focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>

              {amountReceived && (
                <div className="flex justify-between items-center px-3 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-[11px] font-mono tabular-nums">
                  <span className="text-slate-300">Rendu Monnaie :</span>
                  <span className="font-bold text-emerald-400">
                    {currency === 'USD'
                      ? `$ ${changeGiven.toFixed(2)}`
                      : `${Math.round(changeGiven).toLocaleString()} FC`}
                  </span>
                </div>
              )}
            </>
          )}

          <div className="py-2.5 px-3.5 bg-[#0e1627] rounded-xl border border-blue-500/30 flex items-center justify-between gap-2 tabular-nums">
            <div>
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">
                NET À PAYER :
              </span>
              <span className="text-[10px] text-slate-500 font-mono">
                Taux : 1 USD = {exchangeRate} FC
              </span>
            </div>
            <div className="text-right">
              <div className="text-xl sm:text-2xl font-mono font-extrabold text-white tracking-tight leading-none">
                $ {netTotalUSD.toFixed(2)}
              </div>
              <div className="text-xs font-mono font-bold text-emerald-400 mt-0.5">
                {netTotalCDF.toLocaleString()} FC
              </div>
            </div>
          </div>

          {clinicalAlerts.length > 0 && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 space-y-1 text-[11px]">
              <div className="font-bold text-rose-300 flex items-center gap-1.5">
                <ShieldAlert size={14} className="shrink-0" />
                <span>Alerte Pharmacologique ({clinicalAlerts.length})</span>
              </div>
              {clinicalAlerts.map((al, idx) => (
                <div key={idx} className="text-rose-200 leading-snug">
                  • {al.message}
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={finalizeSale}
            disabled={cart.length === 0 || isProcessing}
            className="w-full py-3.5 min-h-[48px] rounded-xl bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800/80 disabled:text-slate-600 font-bold text-sm text-white shadow-lg shadow-blue-600/20 transition-all cursor-pointer flex items-center justify-center gap-2"
          >
            <Receipt size={18} />
            {isProcessing ? 'Enregistrement de la vente...' : 'Valider la Vente et Imprimer Ticket'}
          </button>
        </div>
      </div>

      {/* Official Printable Thermal Receipt Modal */}
      <Modal
        isOpen={isReceiptModalOpen}
        onClose={() => setIsReceiptModalOpen(false)}
        title="Ticket de Caisse Encaissé (Imprimante Thermique)"
        maxWidth="max-w-sm"
      >
        {lastTicket && (
          <div className="space-y-4 font-mono text-xs text-slate-300">
            <div className="text-center pb-3 border-b border-dashed border-slate-700 space-y-1">
              <div className="font-extrabold text-white text-sm">SHEKINAH PHARMA</div>
              <div className="text-[11px] text-slate-400">Pharmacie Centrale - Kinshasa</div>
              <div className="text-[10px] text-slate-500">
                Ticket #{lastTicket.id} · {lastTicket.date}
              </div>
              <div className="text-[10px] text-slate-400">Opérateur : {lastTicket.cashier}</div>
            </div>

            <div className="space-y-1.5 py-2 border-b border-dashed border-slate-700">
              <div className="text-[10px] text-slate-500 uppercase font-sans font-bold mb-1">
                Articles Délivrés :
              </div>
              {lastTicket.items.map((it: any, i: number) => (
                <div key={i} className="flex justify-between">
                  <span className="line-clamp-1 flex-1 mr-2">
                    {it.name} (×{it.qty})
                  </span>
                  <span className="font-bold text-white shrink-0">
                    $ {(it.price * it.qty).toFixed(2)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1 pt-1 text-xs">
              <div className="flex justify-between">
                <span>Total Brut :</span>
                <span>$ {lastTicket.rawTotalUSD.toFixed(2)}</span>
              </div>
              {lastTicket.discountPercent > 0 && (
                <div className="flex justify-between text-amber-400">
                  <span>Remise accordée :</span>
                  <span>-{lastTicket.discountPercent}%</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold text-white pt-1 border-t border-slate-800">
                <span>NET PAYÉ (USD) :</span>
                <span>$ {lastTicket.totalUSD.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-xs font-bold text-emerald-400">
                <span>NET PAYÉ (CDF) :</span>
                <span>{lastTicket.totalCDF.toLocaleString()} FC</span>
              </div>
              <div className="flex justify-between text-slate-400 text-[11px] pt-1">
                <span>Règlement :</span>
                <span>{lastTicket.paymentMethod}</span>
              </div>
              {lastTicket.paymentBreakdown && (
                <div className="pt-1.5 mt-1 border-t border-dashed border-slate-700/70 space-y-0.5 text-[11px] text-slate-300">
                  {lastTicket.paymentBreakdown.cashUSD > 0 && (
                    <div className="flex justify-between">
                      <span>Espèces USD :</span>
                      <span>$ {lastTicket.paymentBreakdown.cashUSD.toFixed(2)}</span>
                    </div>
                  )}
                  {lastTicket.paymentBreakdown.cashCDF > 0 && (
                    <div className="flex justify-between">
                      <span>Espèces CDF :</span>
                      <span>{lastTicket.paymentBreakdown.cashCDF.toLocaleString()} FC</span>
                    </div>
                  )}
                  {lastTicket.paymentBreakdown.mobileUSD > 0 && (
                    <div className="flex justify-between">
                      <span>{lastTicket.paymentBreakdown.mobileProvider || 'Mobile'} :</span>
                      <span>$ {lastTicket.paymentBreakdown.mobileUSD.toFixed(2)}</span>
                    </div>
                  )}
                  {lastTicket.paymentBreakdown.changeUSD > 0 && (
                    <div className="flex justify-between text-emerald-400 font-bold">
                      <span>Monnaie rendue :</span>
                      <span>
                        {Math.round(
                          lastTicket.paymentBreakdown.changeUSD *
                            (lastTicket.paymentBreakdown.exchangeRate || exchangeRate)
                        ).toLocaleString()}{' '}
                        FC
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <div className="text-[10px] font-sans font-bold uppercase tracking-wider text-slate-400">
                Imprimer ou enregistrer le reçu :
              </div>
              <ReportExportMenu
                variant="inline"
                buildReport={() =>
                  buildSingleInvoiceReport(
                    {
                      ticketId: lastTicket.id,
                      date: lastTicket.date,
                      cashier: lastTicket.cashier,
                      client: lastTicket.client || clientType,
                      items: lastTicket.items,
                      totalUSD: lastTicket.totalUSD,
                      paymentMethod: lastTicket.paymentMethod,
                    },
                    {
                      operator: lastTicket.cashier,
                      siteName: currentUser?.siteName || 'Pharmacie Centrale',
                      exchangeRate,
                    }
                  )
                }
              />
              <button
                type="button"
                onClick={() => setIsReceiptModalOpen(false)}
                className="w-full min-h-[40px] px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold rounded-xl cursor-pointer font-sans"
              >
                Fermer
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
