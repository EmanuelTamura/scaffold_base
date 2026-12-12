import React, { useCallback, useEffect, useMemo, useState } from 'react';
import catalog from '../../../shared/catalog.json';

const money = (n) => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const levelOf = (lvl) => catalog.levels[String(lvl)];
const catalogByName = new Map(catalog.burgers.map((b) => [b.name.toLowerCase(), b]));

async function getJSON(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = await res.json();
  return json.data ?? json;
}

const NAV = [
  { id: 'resumen', label: 'Resumen' },
  { id: 'hamburguesas', label: 'Hamburguesas' },
  { id: 'clientes', label: 'Clientes' },
  { id: 'base-de-datos', label: 'Base de datos' }
];

export default function App() {
  const [products, setProducts] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [health, setHealth] = useState(null);
  const [apiError, setApiError] = useState('');
  const [loading, setLoading] = useState(true);
  const [checkedAt, setCheckedAt] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [p, m, h] = await Promise.all([getJSON('/api/products'), getJSON('/api/metrics'), getJSON('/api/health')]);
      setProducts(p);
      setMetrics(m);
      setHealth(h);
      setApiError('');
    } catch (err) {
      setApiError(err.message);
      setProducts((prev) => prev ?? catalog.burgers); // respaldo: catálogo estático
    } finally {
      setLoading(false);
      setCheckedAt(new Date());
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => {
      getJSON('/api/health').then((h) => { setHealth(h); setCheckedAt(new Date()); }).catch(() => setHealth(null));
    }, 15000);
    return () => clearInterval(t);
  }, [load]);

  const resetDemo = async () => {
    if (!window.confirm('¿Restablecer hamburguesas y órdenes a los datos demo? Se perderán las órdenes nuevas.')) return;
    try {
      await getJSON('/api/reset', { method: 'POST' });
      await load();
    } catch (err) {
      setApiError(err.message);
    }
  };

  const salesByName = useMemo(() => new Map((metrics?.topBurgers || []).map((b) => [b.name.toLowerCase(), b])), [metrics]);

  const rows = useMemo(() => (products || []).map((p) => {
    const ref = catalogByName.get(p.name.toLowerCase());
    const sales = salesByName.get(p.name.toLowerCase());
    return { ...p, level: ref?.level, units: sales?.units || 0, revenue: sales?.revenue || 0 };
  }), [products, salesByName]);

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">HR</span>
          <div>
            <strong>Hamburger Rapid</strong>
            <small>Panel administrativo</small>
          </div>
        </div>
        <nav>
          {NAV.map((n) => <a key={n.id} href={`#${n.id}`}>{n.label}</a>)}
        </nav>
        <div className="sidebar-foot">
          <a href="/">🌐 Ver la web</a>
          <a href="/app">📱 Abrir la PWA</a>
        </div>
      </aside>

      <main className="main">
        <header className="page-head" id="resumen">
          <div>
            <span className="eyebrow">Resumen general</span>
            <h1>Panel de control</h1>
            <p className="muted">
              {checkedAt ? `Actualizado ${checkedAt.toLocaleTimeString('es')}` : 'Cargando datos…'}
            </p>
          </div>
          <div className="actions">
            <button className="btn btn-outline" onClick={resetDemo} disabled={!!apiError}>Restablecer demo</button>
            <button className="btn btn-dark" onClick={load} disabled={loading}>{loading ? 'Actualizando…' : 'Actualizar'}</button>
          </div>
        </header>

        {apiError && (
          <div className="alert" role="status">
            <strong>⚠ API no disponible</strong> ({apiError}). Se muestra el catálogo estático; las métricas requieren el servidor
            (<code>npm run server</code>).
          </div>
        )}

        <Kpis totals={metrics?.totals} />

        <section className="grid-2">
          <TopBurgers data={metrics?.topBurgers} />
          <Segments customers={metrics?.customers} />
        </section>

        <BurgersTable rows={rows} />
        <CustomersTable customers={metrics?.customers} />
        <DatabasePanel health={health} totals={metrics?.totals} apiError={apiError} checkedAt={checkedAt} />
      </main>
    </div>
  );
}

function Kpis({ totals }) {
  const items = [
    { label: 'Ingresos totales', value: totals ? money(totals.revenue) : '—' },
    { label: 'Órdenes', value: totals?.orders ?? '—' },
    { label: 'Clientes activos', value: totals?.customers ?? '—' },
    { label: 'Ticket promedio', value: totals ? money(totals.avgTicket) : '—' },
    { label: 'Hamburguesas vendidas', value: totals?.unitsSold ?? '—' }
  ];
  return (
    <section className="kpis">
      {items.map((k) => (
        <div key={k.label} className="kpi">
          <small>{k.label}</small>
          <strong>{k.value}</strong>
        </div>
      ))}
    </section>
  );
}

function TopBurgers({ data }) {
  const [hover, setHover] = useState(null);
  const list = (data || []).slice(0, 10);
  const max = Math.max(1, ...list.map((b) => b.units));
  return (
    <div className="card">
      <div className="card-head">
        <h2>Hamburguesas más vendidas</h2>
        <small className="muted">Unidades vendidas</small>
      </div>
      {list.length === 0 ? <Empty /> : (
        <ul className="bars">
          {list.map((b) => (
            <li
              key={b.name}
              onMouseEnter={() => setHover(b.name)}
              onMouseLeave={() => setHover(null)}
              className={hover && hover !== b.name ? 'dim' : ''}
            >
              <span className="bar-label">{b.name}</span>
              <span className="bar-track">
                <span className="bar-fill" style={{ width: `${(b.units / max) * 100}%` }} />
                {hover === b.name && (
                  <span className="tooltip" role="tooltip">
                    <strong>{b.name}</strong>
                    <span>{b.units} unidades · {money(b.revenue)}</span>
                  </span>
                )}
              </span>
              <span className="bar-value">{b.units}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SEGMENTS = [
  { key: 'VIP', hint: 'Consumo ≥ $150' },
  { key: 'Frecuente', hint: '3 o más órdenes' },
  { key: 'Ocasional', hint: 'Menos de 3 órdenes' }
];

function Segments({ customers }) {
  const total = customers?.length || 0;
  return (
    <div className="card">
      <div className="card-head">
        <h2>Clientes por consumo</h2>
        <small className="muted">{total} clientes</small>
      </div>
      {!customers ? <Empty /> : (
        <div className="segments">
          {SEGMENTS.map((s) => {
            const group = customers.filter((c) => c.segment === s.key);
            const spent = group.reduce((sum, c) => sum + c.spent, 0);
            return (
              <div key={s.key} className="segment">
                <span className={`seg seg-${s.key.toLowerCase()}`}>{s.key}</span>
                <div className="segment-info">
                  <small className="muted">{s.hint}</small>
                  <small>{money(spent)} en consumo</small>
                </div>
                <strong>{group.length}</strong>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function BurgersTable({ rows }) {
  return (
    <section className="card" id="hamburguesas">
      <div className="card-head">
        <h2>Hamburguesas disponibles</h2>
        <small className="muted">{rows.length} productos</small>
      </div>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Hamburguesa</th><th>Categoría</th><th>Especialidad</th>
              <th className="num">Precio</th><th className="num">Stock</th><th className="num">Vendidas</th><th className="num">Ingresos</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const l = r.level ? levelOf(r.level) : null;
              const stockState = r.stock <= 0 ? 'Agotado' : r.stock < 30 ? 'Bajo' : 'Disponible';
              return (
                <tr key={r.id}>
                  <td>
                    <div className="product">
                      <Thumb src={r.image} alt={r.name} />
                      <strong>{r.name}</strong>
                    </div>
                  </td>
                  <td className="muted">{r.category}</td>
                  <td>{l ? <span className={`badge tone-${l.tone}`}>{'★'.repeat(r.level)} {l.label}</span> : <span className="muted">—</span>}</td>
                  <td className="num">{money(r.price)}</td>
                  <td className="num">
                    {r.stock} <span className={`stock stock-${stockState.toLowerCase()}`}>{stockState}</span>
                  </td>
                  <td className="num">{r.units}</td>
                  <td className="num">{money(r.revenue)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function CustomersTable({ customers }) {
  const max = Math.max(1, ...(customers || []).map((c) => c.spent));
  return (
    <section className="card" id="clientes">
      <div className="card-head">
        <h2>Ranking de clientes según consumo</h2>
        <small className="muted">Ordenado por gasto total</small>
      </div>
      {!customers ? <Empty /> : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th><th>Cliente</th><th>Segmento</th><th className="num">Órdenes</th>
                <th className="num">Unidades</th><th>Favorita</th><th>Consumo</th><th>Última orden</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c, i) => (
                <tr key={c.email || c.name}>
                  <td className="muted">{i + 1}</td>
                  <td>
                    <strong>{c.name}</strong>
                    <div className="muted small">{c.email || 'sin correo'}</div>
                  </td>
                  <td><span className={`seg seg-${c.segment.toLowerCase()}`}>{c.segment}</span></td>
                  <td className="num">{c.orders}</td>
                  <td className="num">{c.units}</td>
                  <td className="muted">{c.favorite}</td>
                  <td>
                    <div className="spend" title={`${c.name}: ${money(c.spent)}`}>
                      <span className="spend-track"><span className="bar-fill" style={{ width: `${(c.spent / max) * 100}%` }} /></span>
                      <span>{money(c.spent)}</span>
                    </div>
                  </td>
                  <td className="muted">{new Date(c.lastOrder).toLocaleDateString('es', { day: '2-digit', month: 'short' })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DatabasePanel({ health, totals, apiError, checkedAt }) {
  const db = health?.database;
  const state = apiError ? 'offline' : db?.connected ? 'mysql' : 'memory';
  const label = { offline: 'API sin respuesta', mysql: 'Conectado a MySQL', memory: 'Modo In-Memory' }[state];
  const uptime = health ? `${Math.floor(health.uptime / 3600)} h ${Math.floor((health.uptime % 3600) / 60)} min` : '—';
  return (
    <section className="card" id="base-de-datos">
      <div className="card-head">
        <h2>Estado de la base de datos</h2>
        <span className={`db-state db-${state}`}>● {label}</span>
      </div>
      <dl className="db-grid">
        <div><dt>Motor</dt><dd>{db ? (db.mode === 'mysql' ? 'MySQL' : 'Memoria (demo)') : '—'}</dd></div>
        <div><dt>Host</dt><dd>{db?.host || '—'}</dd></div>
        <div><dt>Base de datos</dt><dd>{db?.database || '—'}</dd></div>
        <div><dt>Usuario</dt><dd>{db?.user || '—'}</dd></div>
        <div><dt>Productos</dt><dd>{totals?.products ?? '—'}</dd></div>
        <div><dt>Órdenes registradas</dt><dd>{totals?.orders ?? '—'}</dd></div>
        <div><dt>Uptime del servidor</dt><dd>{uptime}</dd></div>
        <div><dt>Última verificación</dt><dd>{checkedAt ? checkedAt.toLocaleTimeString('es') : '—'}</dd></div>
      </dl>
      {db?.error && <p className="db-error"><strong>Último error:</strong> {db.error}</p>}
    </section>
  );
}

function Thumb({ src, alt }) {
  const [failed, setFailed] = useState(false);
  if (failed || !src) return <span className="thumb thumb-fallback" aria-label={alt}>🍔</span>;
  return <img className="thumb" src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
}

function Empty() {
  return <p className="muted empty">Sin datos: conecta el servidor para ver métricas.</p>;
}
