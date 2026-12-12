import { useEffect, useState } from 'react';
import catalog from '../../../shared/catalog.json';

export const { brand, burgers, levels, offers } = catalog;

export const money = (n) => `$${Number(n).toFixed(2)}`;
export const levelOf = (lvl) => levels[String(lvl)];
export const burgerById = (id) => burgers.find((b) => b.id === Number(id));
export const offerPrice = (offer) => {
  const b = burgerById(offer.burgerId);
  return Math.round(b.price * (100 - offer.discountPct)) / 100;
};

// Estado persistido en localStorage
export function usePersistentState(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* almacenamiento lleno o bloqueado */ }
  }, [key, value]);
  return [value, setValue];
}

// Reloj para refrescar estados de órdenes
export function useNow(intervalMs = 5000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

// Estado simulado de la orden según el tiempo transcurrido (demo acelerada)
export const ORDER_STEPS = [
  { key: 'recibida', label: 'Recibida', until: 20 },
  { key: 'preparando', label: 'En preparación', until: 60 },
  { key: 'en-camino', label: 'En camino', until: 120 },
  { key: 'entregada', label: 'Entregada', until: Infinity }
];

export function orderStep(order, now) {
  const elapsed = (now - new Date(order.createdAt).getTime()) / 1000;
  const idx = ORDER_STEPS.findIndex((s) => elapsed < s.until);
  return { index: idx, ...ORDER_STEPS[idx] };
}

// Envía la orden a la API; si no hay servidor, la guarda localmente (modo offline)
export async function submitOrder({ profile, cart }) {
  const payload = {
    customerName: profile.name || 'Invitado',
    customerEmail: profile.email || '',
    items: cart.map((l) => ({ burgerId: l.burgerId, qty: l.qty, offerId: l.offerId }))
  };
  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const json = await res.json();
    if (!res.ok || !json.success) throw new Error(json.error || 'Error en la API');
    return { ...json.data, synced: true };
  } catch {
    const items = cart.map((l) => ({
      burgerId: l.burgerId, name: burgerById(l.burgerId).name, qty: l.qty, unitPrice: l.unitPrice, offerId: l.offerId
    }));
    return {
      id: Date.now(),
      customerName: payload.customerName,
      customerEmail: payload.customerEmail,
      items,
      total: Math.round(items.reduce((s, i) => s + i.qty * i.unitPrice, 0) * 100) / 100,
      status: 'recibida',
      createdAt: new Date().toISOString(),
      synced: false
    };
  }
}
