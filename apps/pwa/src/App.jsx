import React, { useEffect, useMemo, useState } from 'react';
import {
  brand, burgers, levels, offers, money, levelOf, burgerById, offerPrice,
  usePersistentState, useNow, ORDER_STEPS, orderStep, submitOrder
} from './store';

const TABS = [
  { key: 'menu', label: 'Menú', icon: IconMenu },
  { key: 'offers', label: 'Ofertas', icon: IconTag },
  { key: 'orders', label: 'Órdenes', icon: IconBag },
  { key: 'profile', label: 'Perfil', icon: IconUser }
];

export default function App() {
  const [tab, setTab] = useState('menu');
  const [cart, setCart] = usePersistentState('hr.cart', []);
  const [orders, setOrders] = usePersistentState('hr.orders', []);
  const [profile, setProfile] = usePersistentState('hr.profile', { name: '', email: '' });
  const [detail, setDetail] = useState(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [toast, setToast] = useState('');
  const [isOnline, setIsOnline] = useState(navigator.onLine);

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    // Enlace profundo desde la landing: /app/?burger=slug
    const slug = new URLSearchParams(window.location.search).get('burger');
    const fromLink = burgers.find((b) => b.slug === slug);
    if (fromLink) setDetail(fromLink);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 2200);
    return () => clearTimeout(t);
  }, [toast]);

  const cartCount = cart.reduce((s, l) => s + l.qty, 0);
  const cartTotal = cart.reduce((s, l) => s + l.qty * l.unitPrice, 0);

  const addToCart = (burgerId, offer = null) => {
    const b = burgerById(burgerId);
    const key = offer ? `${b.id}:${offer.id}` : `${b.id}`;
    const unitPrice = offer ? offerPrice(offer) : b.price;
    setCart((prev) => {
      const found = prev.find((l) => l.key === key);
      if (found) return prev.map((l) => (l.key === key ? { ...l, qty: l.qty + 1 } : l));
      return [...prev, { key, burgerId: b.id, offerId: offer?.id, qty: 1, unitPrice }];
    });
    setToast(`${b.name} agregada al carrito`);
  };

  const updateQty = (key, delta) => {
    setCart((prev) => prev
      .map((l) => (l.key === key ? { ...l, qty: l.qty + delta } : l))
      .filter((l) => l.qty > 0));
  };

  const placeOrder = async () => {
    const order = await submitOrder({ profile, cart });
    setOrders((prev) => [order, ...prev]);
    setCart([]);
    return order;
  };

  return (
    <div className="app">
      <header className="appbar">
        <div className="brand">
          <span className="brand-mark">HR</span>
          <div>
            <strong>{brand.name}</strong>
            <small className={isOnline ? 'online' : 'offline'}>{isOnline ? '● En línea' : '● Sin conexión'}</small>
          </div>
        </div>
        <button className="cart-btn" onClick={() => setCartOpen(true)} aria-label="Abrir carrito">
          <IconBag />
          {cartCount > 0 && <span className="cart-count">{cartCount}</span>}
        </button>
      </header>

      <main className="content fade-in" key={tab}>
        {tab === 'menu' && <MenuTab onOpen={setDetail} onAdd={addToCart} profile={profile} />}
        {tab === 'offers' && <OffersTab onAdd={addToCart} />}
        {tab === 'orders' && <OrdersTab orders={orders} onGoMenu={() => setTab('menu')} />}
        {tab === 'profile' && <ProfileTab profile={profile} setProfile={setProfile} orders={orders} onToast={setToast} />}
      </main>

      {cartCount > 0 && !cartOpen && (
        <button className="cart-bar" onClick={() => setCartOpen(true)}>
          <span>{cartCount} {cartCount === 1 ? 'producto' : 'productos'}</span>
          <strong>Ver carrito · {money(cartTotal)}</strong>
        </button>
      )}

      <nav className="tabbar">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button key={key} className={tab === key ? 'is-active' : ''} onClick={() => setTab(key)}>
            <Icon />
            <span>{label}</span>
            {key === 'orders' && orders.length > 0 && <i className="dot" />}
          </button>
        ))}
      </nav>

      {detail && (
        <BurgerSheet burger={detail} onClose={() => setDetail(null)} onAdd={(id) => { addToCart(id); setDetail(null); }} />
      )}
      {cartOpen && (
        <CartSheet
          cart={cart}
          total={cartTotal}
          profile={profile}
          onQty={updateQty}
          onClose={() => setCartOpen(false)}
          onPlace={placeOrder}
          onViewOrders={() => { setCartOpen(false); setTab('orders'); }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

/* ---------------- Menú ---------------- */
function MenuTab({ onOpen, onAdd, profile }) {
  const [level, setLevel] = useState('all');
  const [query, setQuery] = useState('');
  const list = useMemo(() => burgers.filter((b) =>
    (level === 'all' || String(b.level) === level) &&
    b.name.toLowerCase().includes(query.trim().toLowerCase())
  ), [level, query]);
  const firstName = (profile.name || '').split(' ')[0];

  return (
    <section>
      <div className="greeting">
        <p className="muted">{firstName ? `Hola, ${firstName}` : 'Hola'} 👋</p>
        <h1>¿Qué se te antoja hoy?</h1>
      </div>
      <input
        className="search"
        type="search"
        placeholder="Buscar hamburguesa…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="chips">
        <button className={level === 'all' ? 'chip is-active' : 'chip'} onClick={() => setLevel('all')}>Todas</button>
        {Object.entries(levels).map(([k, l]) => (
          <button key={k} className={level === k ? 'chip is-active' : 'chip'} onClick={() => setLevel(k)}>{l.label}</button>
        ))}
      </div>
      <ul className="menu-list">
        {list.map((b) => (
          <li key={b.id} className="menu-item">
            <button className="menu-media" onClick={() => onOpen(b)} aria-label={`Ver ${b.name}`}>
              <Img src={b.image} alt={b.name} />
            </button>
            <div className="menu-info" onClick={() => onOpen(b)}>
              <LevelBadge level={b.level} />
              <h3>{b.name}</h3>
              <p className="muted small">{b.tagline}</p>
              <strong className="price">{money(b.price)}</strong>
            </div>
            <button className="add-btn" onClick={() => onAdd(b.id)} aria-label={`Agregar ${b.name}`}>+</button>
          </li>
        ))}
        {list.length === 0 && <li className="empty">No encontramos hamburguesas con ese filtro.</li>}
      </ul>
    </section>
  );
}

/* ---------------- Ofertas ---------------- */
function OffersTab({ onAdd }) {
  return (
    <section>
      <div className="greeting">
        <p className="muted">Solo por tiempo limitado</p>
        <h1>Ofertas de la semana</h1>
      </div>
      <ul className="offer-list">
        {offers.map((o, i) => {
          const b = burgerById(o.burgerId);
          return (
            <li key={o.id} className={`offer offer-${i % 4}`}>
              <div className="offer-copy">
                <span className="offer-tag">{o.tag}</span>
                <h3>{o.title}</h3>
                <p>{o.description}</p>
                <div className="offer-prices">
                  <strong>{money(offerPrice(o))}</strong>
                  <s>{money(b.price)}</s>
                </div>
                <button className="btn btn-dark btn-sm" onClick={() => onAdd(b.id, o)}>Agregar al carrito</button>
              </div>
              <Img src={b.image} alt={b.name} className="offer-img" />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------------- Órdenes ---------------- */
function OrdersTab({ orders, onGoMenu }) {
  const now = useNow(3000);
  if (orders.length === 0) {
    return (
      <section className="empty-state">
        <div className="empty-icon"><IconBag /></div>
        <h2>Aún no tienes órdenes</h2>
        <p className="muted">Tus pedidos aparecerán aquí con su estado en tiempo real.</p>
        <button className="btn btn-accent" onClick={onGoMenu}>Explorar el menú</button>
      </section>
    );
  }
  return (
    <section>
      <div className="greeting">
        <p className="muted">{orders.length} {orders.length === 1 ? 'pedido' : 'pedidos'}</p>
        <h1>Mis órdenes</h1>
      </div>
      <ul className="order-list">
        {orders.map((o) => {
          const step = orderStep(o, now);
          return (
            <li key={o.id} className="order">
              <div className="order-head">
                <div>
                  <strong>Orden #{String(o.id).slice(-5)}</strong>
                  <small className="muted">{new Date(o.createdAt).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}</small>
                </div>
                <span className={`status status-${step.key}`}>{step.label}</span>
              </div>
              <div className="progress" aria-label={`Estado: ${step.label}`}>
                {ORDER_STEPS.map((s, i) => <span key={s.key} className={i <= step.index ? 'on' : ''} />)}
              </div>
              <ul className="order-items">
                {o.items.map((i) => (
                  <li key={`${i.burgerId}-${i.offerId || ''}`}>
                    <span>{i.qty}× {i.name}</span>
                    <span>{money(i.qty * i.unitPrice)}</span>
                  </li>
                ))}
              </ul>
              <div className="order-foot">
                <small className="muted">{o.synced ? 'Sincronizada con el servidor' : 'Guardada en el dispositivo'}</small>
                <strong>{money(o.total)}</strong>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ---------------- Perfil ---------------- */
function ProfileTab({ profile, setProfile, orders, onToast }) {
  const [form, setForm] = useState(profile);
  const [installEvt, setInstallEvt] = useState(null);

  useEffect(() => {
    const h = (e) => { e.preventDefault(); setInstallEvt(e); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);

  const spent = orders.reduce((s, o) => s + o.total, 0);
  const favorite = useMemo(() => {
    const count = {};
    orders.forEach((o) => o.items.forEach((i) => { count[i.name] = (count[i.name] || 0) + i.qty; }));
    return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0];
  }, [orders]);
  const initials = (profile.name || 'Invitado').split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const tier = spent >= 150 ? 'VIP' : orders.length >= 3 ? 'Frecuente' : 'Nuevo';

  const save = (e) => {
    e.preventDefault();
    setProfile({ name: form.name.trim(), email: form.email.trim() });
    onToast('Perfil actualizado');
  };

  const install = async () => {
    if (!installEvt) {
      onToast('Usa "Agregar a pantalla de inicio" en tu navegador');
      return;
    }
    installEvt.prompt();
    await installEvt.userChoice;
    setInstallEvt(null);
  };

  return (
    <section>
      <div className="profile-card">
        <div className="avatar">{initials}</div>
        <div>
          <h2>{profile.name || 'Invitado'}</h2>
          <p className="muted small">{profile.email || 'Sin correo registrado'}</p>
        </div>
        <span className="tier">{tier}</span>
      </div>

      <div className="kpis">
        <div><small>Órdenes</small><strong>{orders.length}</strong></div>
        <div><small>Consumo</small><strong>{money(spent)}</strong></div>
        <div><small>Favorita</small><strong className="ellipsis">{favorite || '—'}</strong></div>
      </div>

      <form className="panel" onSubmit={save}>
        <h3>Mis datos</h3>
        <label>
          Nombre
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Tu nombre" />
        </label>
        <label>
          Correo
          <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="tu@correo.com" />
        </label>
        <button className="btn btn-dark btn-block" type="submit">Guardar cambios</button>
      </form>

      <div className="panel links">
        <button onClick={install}><span>📲 Instalar la app</span><span>›</span></button>
        <a href="/"><span>🌐 Ver la web</span><span>›</span></a>
        <a href="/admin"><span>📊 Panel administrativo</span><span>›</span></a>
      </div>
    </section>
  );
}

/* ---------------- Hojas inferiores ---------------- */
function Sheet({ children, onClose }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <span className="sheet-handle" />
        {children}
      </div>
    </div>
  );
}

function BurgerSheet({ burger, onClose, onAdd }) {
  return (
    <Sheet onClose={onClose}>
      <Img src={burger.image} alt={burger.name} className="sheet-img" />
      <div className="sheet-body">
        <LevelBadge level={burger.level} />
        <h2>{burger.name}</h2>
        <p className="muted">{burger.description}</p>
        <div className="tags">{burger.ingredients.map((i) => <span key={i}>{i}</span>)}</div>
        <div className="meta">
          <div><small>Calorías</small><strong>{burger.calories} kcal</strong></div>
          <div><small>Preparación</small><strong>{burger.prepTime} min</strong></div>
        </div>
        <button className="btn btn-accent btn-block" onClick={() => onAdd(burger.id)}>
          Agregar · {money(burger.price)}
        </button>
      </div>
    </Sheet>
  );
}

function CartSheet({ cart, total, profile, onQty, onClose, onPlace, onViewOrders }) {
  const [stage, setStage] = useState('cart'); // cart | processing | done
  const [delivery, setDelivery] = useState('domicilio');
  const [payment, setPayment] = useState('efectivo');
  const [placed, setPlaced] = useState(null);
  const fee = 0; // Envío gratis en la versión inicial (el total coincide con el servidor)

  const confirm = async () => {
    setStage('processing');
    const [order] = await Promise.all([onPlace(), new Promise((r) => setTimeout(r, 1200))]);
    setPlaced(order);
    setStage('done');
  };

  if (stage === 'done' && placed) {
    return (
      <Sheet onClose={onClose}>
        <div className="sheet-body success">
          <div className="success-icon">✓</div>
          <h2>¡Pedido confirmado!</h2>
          <p className="muted">Orden #{String(placed.id).slice(-5)} por {money(placed.total)}. Te avisaremos cuando esté en camino.</p>
          <p className="muted small">Compra simulada: no se realizó ningún cobro.</p>
          <button className="btn btn-accent btn-block" onClick={onViewOrders}>Seguir mi orden</button>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet onClose={stage === 'processing' ? undefined : onClose}>
      <div className="sheet-body">
        <h2>Tu carrito</h2>
        {cart.length === 0 ? (
          <p className="muted">Tu carrito está vacío. Agrega algo delicioso desde el menú.</p>
        ) : (
          <>
            <ul className="cart-list">
              {cart.map((l) => {
                const b = burgerById(l.burgerId);
                return (
                  <li key={l.key}>
                    <Img src={b.image} alt={b.name} className="cart-thumb" />
                    <div className="cart-info">
                      <strong>{b.name}</strong>
                      <small className="muted">{money(l.unitPrice)}{l.offerId ? ' · oferta' : ''}</small>
                    </div>
                    <div className="stepper">
                      <button onClick={() => onQty(l.key, -1)} aria-label="Quitar uno">−</button>
                      <span>{l.qty}</span>
                      <button onClick={() => onQty(l.key, 1)} aria-label="Agregar uno">+</button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <h4>Entrega</h4>
            <div className="segmented">
              <button className={delivery === 'domicilio' ? 'is-active' : ''} onClick={() => setDelivery('domicilio')}>A domicilio</button>
              <button className={delivery === 'recoger' ? 'is-active' : ''} onClick={() => setDelivery('recoger')}>Recoger en tienda</button>
            </div>

            <h4>Método de pago (simulado)</h4>
            <div className="segmented">
              <button className={payment === 'efectivo' ? 'is-active' : ''} onClick={() => setPayment('efectivo')}>Efectivo</button>
              <button className={payment === 'demo' ? 'is-active' : ''} onClick={() => setPayment('demo')}>Pago demo</button>
            </div>

            <div className="summary">
              <div><span>Subtotal</span><span>{money(total)}</span></div>
              <div><span>Envío</span><span>{fee ? money(fee) : 'Gratis'}</span></div>
              <div className="summary-total"><span>Total</span><span>{money(total + fee)}</span></div>
            </div>
            {!profile.name && <p className="muted small">Consejo: agrega tu nombre en Perfil para personalizar tus órdenes.</p>}
            <button className="btn btn-accent btn-block" onClick={confirm} disabled={stage === 'processing'}>
              {stage === 'processing' ? <span className="spinner" /> : `Confirmar pedido · ${money(total + fee)}`}
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}

/* ---------------- UI ---------------- */
function LevelBadge({ level }) {
  const l = levelOf(level);
  return <span className={`badge tone-${l.tone}`}>{'★'.repeat(level)} {l.label}</span>;
}

function Img({ src, alt, className = '' }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <div className={`img-fallback ${className}`} role="img" aria-label={alt}>🍔</div>;
  return <img src={src} alt={alt} className={className} loading="lazy" onError={() => setFailed(true)} />;
}

function IconMenu() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 10h16a8 8 0 0 0-16 0Z" /><path d="M3 14h18" /><path d="M5 18h14a1 1 0 0 0 1-1v-1H4v1a1 1 0 0 0 1 1Z" /></svg>;
}
function IconTag() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M3 12V4h8l10 10-8 8L3 12Z" /><circle cx="7.5" cy="8.5" r="1.5" /></svg>;
}
function IconBag() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round"><path d="M5 8h14l-1 12H6L5 8Z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>;
}
function IconUser() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>;
}
