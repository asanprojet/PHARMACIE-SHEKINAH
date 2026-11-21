import { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  MessageSquare,
  Copy,
  Send,
  AlertTriangle,
  Clock,
  UserCheck,
} from 'lucide-react';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';
import { formatReadableError } from './firestoreUtils';
import { createErpDoc, subscribeCollection } from './lib/erpDb';
import ReportExportMenu from './components/ReportExportMenu';
import type { ReportPayload } from './lib/reportExport';

interface NotificationLogRecord {
  id: string;
  channel: 'WHATSAPP' | 'SMS' | 'ALERTE_INTERNE';
  recipientName: string;
  phone: string;
  triggerType: 'RENOUVELLEMENT_CHRONIQUE' | 'RUPTURE_STOCK' | 'PEREMPTION_30J' | 'MANUEL';
  message: string;
  status: 'ENVOYE' | 'COPIE';
  sentBy: string;
  timestamp: string;
}

export default function NotificationsAndReminders() {
  const { authReady, currentUser } = useAuth();
  const { showToast } = useToast();
  const siteId = currentUser?.siteId || 'site1';

  const [patients, setPatients] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [lots, setLots] = useState<any[]>([]);
  const [logs, setLogs] = useState<NotificationLogRecord[]>([]);

  // Composer state
  const [recipientName, setRecipientName] = useState('');
  const [phone, setPhone] = useState('+243');
  const [triggerType, setTriggerType] =
    useState<NotificationLogRecord['triggerType']>('RENOUVELLEMENT_CHRONIQUE');
  const [message, setMessage] = useState(
    'Bonjour, votre pharmacie SHEKINAH PHARMA vous rappelle le renouvellement de votre traitement. Nous restons disponibles 7j/7.'
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!authReady || !currentUser) return;
    const u1 = subscribeCollection(siteId, 'patients', setPatients, () => {});
    const u2 = subscribeCollection(siteId, 'inventory', setProducts, () => {});
    const u3 = subscribeCollection(siteId, 'lots', setLots, () => {});
    const u4 = subscribeCollection(
      siteId,
      'notifications_log',
      (rows) => setLogs(rows as NotificationLogRecord[]),
      (err) => showToast(formatReadableError(err), 'error'),
      { orderByField: 'timestamp', orderDirection: 'desc' }
    );
    return () => {
      u1();
      u2();
      u3();
      u4();
    };
  }, [authReady, currentUser, siteId, showToast]);

  const chronicPatients = useMemo(
    () =>
      patients.filter(
        (p) => String(p.chronicConditions || '').trim().length > 0 && p.chronicConditions !== 'Aucune'
      ),
    [patients]
  );

  const lowStockProducts = useMemo(
    () => products.filter((p) => Number(p.stockLevel || 0) <= Number(p.minStock || 5)),
    [products]
  );

  const expiringLots = useMemo(() => {
    const limitMs = Date.now() + 30 * 24 * 3600 * 1000;
    return lots.filter((l) => {
      const exp = new Date(l.expiryDate).getTime();
      return !Number.isNaN(exp) && exp <= limitMs && l.quarantineStatus !== 'DETRUIT';
    });
  }, [lots]);

  const cleanPhoneForWa = (raw: string) => raw.replace(/[^\d]/g, '');

  const handlePrepareForPatient = (p: any) => {
    setRecipientName(p.fullName || 'Patient');
    setPhone(p.phone || '+243');
    setTriggerType('RENOUVELLEMENT_CHRONIQUE');
    setMessage(
      `Bonjour ${p.fullName}, SHEKINAH PHARMA vous rappelle qu'il est temps de renouveler votre traitement (${p.chronicConditions}). Présentez-vous au comptoir ou répondez à ce message.`
    );
  };

  const handlePrepareStockAlert = () => {
    const topNames = lowStockProducts
      .slice(0, 5)
      .map((p) => `${p.name} (${p.stockLevel || 0})`)
      .join(', ');
    setRecipientName('Direction / Achats Officine');
    setPhone('+243815550192');
    setTriggerType('RUPTURE_STOCK');
    setMessage(
      `ALERTE STOCK CRITIQUE (${lowStockProducts.length} produits) : ${topNames || 'Voir module Achats'}. Merci de lancer le réapprovisionnement.`
    );
  };

  const handleLogNotification = async (channel: NotificationLogRecord['channel'], status: 'ENVOYE' | 'COPIE') => {
    if (!recipientName.trim() || !message.trim()) {
      showToast('Destinataire et message requis.', 'error');
      return;
    }
    setBusy(true);
    const sentBy = currentUser?.displayName || currentUser?.email || 'Pharmacien';
    try {
      await createErpDoc(siteId, 'notifications_log', {
        channel,
        recipientName: recipientName.trim(),
        phone: phone.trim(),
        triggerType,
        message: message.trim(),
        status,
        sentBy,
        timestamp: new Date().toISOString(),
      });
      if (status === 'COPIE' && navigator.clipboard) {
        await navigator.clipboard.writeText(message.trim()).catch(() => {});
        showToast('Message copié dans le presse-papiers et journalisé.', 'success');
      } else {
        showToast(`Relance ${channel} enregistrée dans le journal.`, 'success');
      }
    } catch (err) {
      showToast(formatReadableError(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const waHref = `https://wa.me/${cleanPhoneForWa(phone)}?text=${encodeURIComponent(message)}`;

  const buildNotificationsReport = (): ReportPayload => ({
    fileNamePrefix: `Journal_Relances_Clients_${new Date().toISOString().slice(0, 10)}`,
    title: 'Journal des Relances Patients & Alertes Officine',
    siteName: currentUser?.siteName || 'Pharmacie Centrale',
    operator: currentUser?.displayName || currentUser?.email || 'Pharmacien',
    orientation: 'landscape',
    summary: [
      { label: 'Patients Chroniques', value: String(chronicPatients.length) },
      { label: 'Ruptures / Seuils Bas', value: String(lowStockProducts.length) },
      { label: 'Lots ≤ 30 Jours', value: String(expiringLots.length) },
      { label: 'Relances Journalisées', value: String(logs.length) },
    ],
    sections: [
      {
        title: 'Historique WhatsApp & SMS',
        columns: [
          { key: 'date', header: 'Date' },
          { key: 'channel', header: 'Canal' },
          { key: 'recipient', header: 'Destinataire' },
          { key: 'phone', header: 'Téléphone' },
          { key: 'trigger', header: 'Déclencheur' },
          { key: 'message', header: 'Contenu' },
        ],
        rows: logs.map((l) => ({
          date: new Date(l.timestamp).toLocaleString('fr-FR'),
          channel: l.channel,
          recipient: l.recipientName,
          phone: l.phone,
          trigger: l.triggerType,
          message: l.message,
        })),
      },
    ],
  });

  return (
    <div className="p-3.5 sm:p-5 lg:p-6 bg-[#070b14] text-slate-100 min-h-full font-sans space-y-5">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-4 border-b border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <BellRing size={14} className="text-emerald-400 shrink-0" />
            <span>Fidélisation Patients Chroniques &amp; Alertes Direction</span>
          </div>
          <h1 className="text-lg sm:text-xl font-bold text-white tracking-tight">
            Alertes &amp; Relances (WhatsApp / SMS)
          </h1>
        </div>
        <ReportExportMenu label="Journal Relances" buildReport={buildNotificationsReport} />
      </div>

      {/* Live Detected Triggers */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 sm:gap-4 tabular-nums">
        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <UserCheck size={14} className="text-blue-400" /> Patients Chroniques à Suivre
          </span>
          <div className="text-2xl font-mono font-extrabold text-white">{chronicPatients.length}</div>
          <div className="text-[11px] text-slate-400">Dossiers avec pathologie chronique</div>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <AlertTriangle size={14} className="text-rose-400" /> Ruptures &amp; Stocks Bas
          </span>
          <div className="text-2xl font-mono font-extrabold text-rose-400">{lowStockProducts.length}</div>
          <button
            type="button"
            onClick={handlePrepareStockAlert}
            className="text-[11px] text-blue-400 hover:underline cursor-pointer"
          >
            Préparer alerte WhatsApp Direction →
          </button>
        </div>

        <div className="bg-[#0c1222] border border-slate-800/90 rounded-xl p-4 space-y-1">
          <span className="text-xs text-slate-400 flex items-center gap-1.5">
            <Clock size={14} className="text-amber-400" /> Lots Expirant ≤ 30 jours
          </span>
          <div className="text-2xl font-mono font-extrabold text-amber-400">{expiringLots.length}</div>
          <div className="text-[11px] text-slate-400">{logs.length} relance(s) déjà archivée(s)</div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-5 gap-5">
        {/* Suggested Patients Queue */}
        <div className="xl:col-span-2 bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 space-y-3">
          <h2 className="text-sm font-bold text-white">File de Relance Patients</h2>
          <div className="divide-y divide-slate-800/70 max-h-80 overflow-y-auto">
            {chronicPatients.length === 0 && patients.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Ajoutez des patients dans le module Patients &amp; Ordonnances pour générer des rappels automatiques.
              </div>
            ) : (
              (chronicPatients.length > 0 ? chronicPatients : patients).slice(0, 15).map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{p.fullName}</div>
                    <div className="text-[11px] text-slate-400 truncate">
                      {p.phone || 'Sans N°'} · {p.chronicConditions || p.insuranceName || 'Client régulier'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handlePrepareForPatient(p)}
                    className="px-2.5 py-1.5 rounded-lg bg-blue-600/20 border border-blue-500/30 text-blue-300 hover:bg-blue-600/30 font-bold shrink-0 cursor-pointer"
                  >
                    Rédiger
                  </button>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Message Composer & Direct Dispatch */}
        <div className="xl:col-span-3 bg-[#0c1222] border border-slate-800/90 rounded-2xl p-4 sm:p-5 space-y-4 text-xs">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <MessageSquare size={16} className="text-emerald-400" />
            Éditeur de Relance WhatsApp / SMS
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Destinataire</label>
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Nom du patient ou responsable"
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Téléphone WhatsApp / SMS</label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+243 81..."
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 font-mono text-white focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Type de Relance</label>
              <select
                value={triggerType}
                onChange={(e) => setTriggerType(e.target.value as NotificationLogRecord['triggerType'])}
                className="w-full min-h-[40px] bg-[#080d1a] border border-slate-800 rounded-xl px-3 text-white focus:outline-none"
              >
                <option value="RENOUVELLEMENT_CHRONIQUE">Renouvellement Chronique</option>
                <option value="RUPTURE_STOCK">Alerte Rupture Stock</option>
                <option value="PEREMPTION_30J">Alerte Péremption 30j</option>
                <option value="MANUEL">Message Manuel</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Message à expédier</label>
            <textarea
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full bg-[#080d1a] border border-slate-800 rounded-xl p-3 text-white focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => handleLogNotification('WHATSAPP', 'ENVOYE')}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <Send size={14} /> Envoyer via WhatsApp &amp; Archiver
            </a>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleLogNotification('SMS', 'COPIE')}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-200 font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Copy size={14} /> Copier SMS &amp; Journaliser
            </button>
          </div>
        </div>
      </div>

      {/* Log Table */}
      <div className="bg-[#0c1222] border border-slate-800/90 rounded-2xl overflow-hidden">
        <div className="px-4 py-3 bg-[#11192b] border-b border-slate-800 text-xs font-bold uppercase tracking-wider text-slate-300">
          Historique des Notifications Envoyées ({logs.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase bg-[#090e1b]">
                <th className="py-2.5 px-4">Date</th>
                <th className="py-2.5 px-4">Canal</th>
                <th className="py-2.5 px-4">Destinataire</th>
                <th className="py-2.5 px-4">Message</th>
                <th className="py-2.5 px-4">Opérateur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-400">
                    Aucune notification envoyée pour le moment.
                  </td>
                </tr>
              ) : (
                logs.slice(0, 20).map((l) => (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 text-slate-300 whitespace-nowrap">
                      {new Date(l.timestamp).toLocaleString('fr-FR')}
                    </td>
                    <td className="py-2.5 px-4 font-bold text-emerald-400">{l.channel}</td>
                    <td className="py-2.5 px-4">
                      <div className="text-white font-semibold">{l.recipientName}</div>
                      <div className="text-[10px] font-mono text-slate-400">{l.phone}</div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-300 max-w-md">{l.message}</td>
                    <td className="py-2.5 px-4 text-slate-400">{l.sentBy}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
