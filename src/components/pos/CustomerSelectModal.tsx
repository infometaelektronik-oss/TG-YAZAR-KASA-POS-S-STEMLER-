import React, { useEffect, useState } from 'react';
import { Customer } from '../../types/pos';
import { storageService } from '../../services/storageService';
import { audioService } from '../../services/audioService';
import { apiFetch, getAuthToken } from '../../services/apiClient';
import { UserCheck, Search, Plus, X, Phone } from 'lucide-react';

interface CustomerSelectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectCustomer: (customer: Customer) => void;
}

export const CustomerSelectModal: React.FC<CustomerSelectModalProps> = ({
  isOpen,
  onClose,
  onSelectCustomer,
}) => {
  const [customers, setCustomers] = useState<Customer[]>(() => storageService.getCustomers());
  const [search, setSearch] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newLimit, setNewLimit] = useState('2000');
  const [newNotes, setNewNotes] = useState('');

  useEffect(() => {
    if (!isOpen || !getAuthToken()) return;
    apiFetch('/api/customers')
      .then((r) => (r.ok ? r.json() : null))
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          const mapped: Customer[] = rows.map((r: any) => ({
            id: r.id,
            name: r.name,
            phone: r.phone || '',
            address: r.address || '',
            balance: Number(r.balance || 0),
            creditLimit: Number(r.credit_limit ?? r.creditLimit ?? 1500),
            loyaltyPoints: Number(r.loyalty_points ?? r.loyaltyPoints ?? 0),
            notes: r.notes || '',
          }));
          setCustomers(mapped);
          storageService.saveCustomers(mapped);
        }
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const filtered = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(search.toLowerCase()) || c.phone.includes(search)
  );

  const handleCreateCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;

    audioService.clickKey();
    let created: Customer = {
      id: `c-${Date.now()}`,
      name: newName.trim(),
      phone: newPhone.trim(),
      balance: 0,
      creditLimit: parseFloat(newLimit) || 1000,
      notes: newNotes,
    };

    if (getAuthToken()) {
      try {
        const resp = await apiFetch('/api/customers', {
          method: 'POST',
          body: JSON.stringify({
            name: created.name,
            phone: created.phone,
            address: created.notes || '',
            creditLimit: created.creditLimit,
            notes: created.notes,
          }),
        });
        if (resp.ok) {
          const row = await resp.json();
          if (row?.id) {
            created = {
              id: row.id,
              name: row.name,
              phone: row.phone || '',
              address: row.address || '',
              balance: Number(row.balance || 0),
              creditLimit: Number(row.credit_limit ?? created.creditLimit),
              loyaltyPoints: Number(row.loyalty_points || 0),
              notes: row.notes || created.notes,
            };
          }
        }
      } catch {
        // fallback to local list
      }
    }

    const updated = [created, ...customers.filter((c) => c.id !== created.id)];
    storageService.saveCustomers(updated);
    setCustomers(updated);
    setNewName('');
    setNewPhone('');
    setNewNotes('');
    setIsAdding(false);
    onSelectCustomer(created);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-white border-2 border-slate-600 w-full max-w-lg rounded-sm shadow-2xl flex flex-col text-slate-900 overflow-hidden max-h-[92vh]">
        <div className="px-4 py-2.5 bg-gradient-to-b from-[#0b238c] to-[#040e47] border-b border-blue-950 flex items-center justify-between text-white">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4" />
            <h2 className="font-extrabold text-xs sm:text-sm">MÜŞTERİ & CARİ HESAP SEÇİMİ</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-white hover:bg-white/20 rounded-sm cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isAdding ? (
          <div className="p-4 space-y-3 overflow-y-auto">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="İsim veya telefon numarası ara..."
                  className="w-full pl-9 pr-3 py-2 rounded-sm bg-white border border-slate-400 text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-700"
                />
              </div>

              <button
                type="button"
                onClick={() => setIsAdding(true)}
                className="px-3 py-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white font-extrabold text-xs border border-emerald-950 flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>YENİ CARİ</span>
              </button>
            </div>

            <div className="space-y-1.5 max-h-[320px] overflow-y-auto pr-1">
              {filtered.map((c) => (
                <div
                  key={c.id}
                  onClick={() => {
                    audioService.clickKey();
                    onSelectCustomer(c);
                    onClose();
                  }}
                  className="p-2.5 rounded-sm bg-slate-50 hover:bg-sky-50 border border-slate-300 hover:border-blue-600 cursor-pointer transition-all flex items-center justify-between"
                >
                  <div>
                    <h3 className="font-extrabold text-xs sm:text-sm text-slate-900">{c.name}</h3>
                    <div className="flex items-center gap-3 text-[11px] text-slate-600 font-mono mt-0.5">
                      <span className="flex items-center gap-1">
                        <Phone className="w-3 h-3 text-slate-500" />
                        {c.phone}
                      </span>
                      {c.notes && (
                        <span className="text-slate-500 truncate max-w-[160px]">{c.notes}</span>
                      )}
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`font-mono font-black text-sm ${
                        c.balance > 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {c.balance.toFixed(2).replace('.', ',')} TL
                    </div>
                    <span className="text-[10px] font-bold text-slate-500">
                      Limit: {c.creditLimit.toFixed(0)} TL
                    </span>
                  </div>
                </div>
              ))}

              {filtered.length === 0 && (
                <div className="py-8 text-center text-slate-500 text-xs font-bold">
                  Eşleşen müşteri bulunamadı.
                </div>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateCustomer} className="p-4 space-y-3 text-xs">
            <div>
              <label className="block text-slate-700 font-bold mb-1">
                Müşteri Ad Soyad / Ünvan *:
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Örn: Hasan Yurt, Çınar Ekmek Fırını..."
                className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 text-slate-900 font-semibold"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Telefon Numarası:</label>
              <input
                type="text"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="05XX XXX XX XX"
                className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">
                Açık Hesap Kredi Limiti (TL):
              </label>
              <input
                type="number"
                value={newLimit}
                onChange={(e) => setNewLimit(e.target.value)}
                className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
              />
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Not / Adres:</label>
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Örn: 2 No'lu Daire, Komşu esnaf..."
                className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 text-slate-900"
              />
            </div>

            <div className="pt-2 flex items-center justify-between border-t border-slate-300">
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="px-4 py-2 rounded-sm bg-slate-200 border border-slate-400 text-slate-900 font-extrabold cursor-pointer"
              >
                GERİ DÖN
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white font-extrabold border border-emerald-950 shadow cursor-pointer"
              >
                MÜŞTERİYİ KAYDET & SEÇ
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
