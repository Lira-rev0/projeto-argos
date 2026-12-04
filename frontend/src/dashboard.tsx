import { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  Boxes,
  CalendarCheck2,
  CalendarClock,
  Clock3,
  PackageCheck,
  UsersRound,
} from 'lucide-react';
import { api, problem, when, type Overview, type Rental, type View } from './data';
import { AssetIcon, Badge, Blank } from './ui';
type Props = {
  revision: number;
  navigate: (view: View, status?: string) => void;
  inspect: (r: Rental) => void;
};
export function Dashboard({ revision, navigate, inspect }: Props) {
  const [data, setData] = useState<Overview | null>(null),
    [error, setError] = useState(''),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    api<Overview>('overview')
      .then((d) => {
        if (live) setData(d);
      })
      .catch((e) => {
        if (live) setError(problem(e));
      });
    return () => {
      live = false;
    };
  }, [revision, attempt]);
  if (error)
    return (
      <p role="alert" className="error">
        {error} <button onClick={() => retry((n) => n + 1)}>Tentar novamente</button>
      </p>
    );
  if (!data) return <Blank>Carregando operação…</Blank>;
  const cards = [
    {
      label: 'Aguardando retirada',
      value: data.reserved,
      icon: CalendarCheck2,
      click: () => navigate('rentals', 'RESERVED'),
      color: 'green',
    },
    {
      label: 'Em locação',
      value: data.out,
      icon: PackageCheck,
      click: () => navigate('rentals', 'OUT'),
      color: 'blue',
    },
    {
      label: 'Equipamentos',
      value: data.equipment,
      icon: Boxes,
      click: () => navigate('equipment'),
      color: 'purple',
    },
    {
      label: 'Clientes',
      value: data.customers,
      icon: UsersRound,
      click: () => navigate('customers'),
      color: 'sand',
    },
  ];
  return (
    <>
      <div className="metrics">
        {cards.map(({ label, value, icon: Icon, click, color }) => (
          <button key={label} className={'metric ' + color} onClick={click}>
            <span className="metric-top">
              <span className="metric-icon">
                <Icon size={20} />
              </span>
            </span>
            <strong>{value.toString().padStart(2, '0')}</strong>
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="agenda">
        <section className="panel">
          <div className="panel-head">
            <div className="heading-icon">
              <CalendarClock size={21} />
              <h2>Próximas retiradas</h2>
            </div>
            <button className="text-btn" onClick={() => navigate('rentals', 'RESERVED')}>
              Ver reservas
            </button>
          </div>
          {data.pickups.length ? (
            <div className="agenda-items">
              {data.pickups.map((r) => (
                <button className="agenda-row" key={r.id} onClick={() => inspect(r)}>
                  <AssetIcon category={r.equipment.category} />
                  <span className="row-text">
                    <strong>{r.equipment.name}</strong>
                    <small>{r.customer.name}</small>
                  </span>
                  <time className="schedule-time" dateTime={r.startsAt}>
                    <span>
                      {new Date(r.startsAt).toLocaleDateString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                      })}
                    </span>
                    <strong>
                      {new Date(r.startsAt).toLocaleTimeString('pt-BR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </strong>
                  </time>
                </button>
              ))}
            </div>
          ) : (
            <Blank>Nenhuma retirada pendente.</Blank>
          )}
        </section>
        <section className="panel">
          <div className="panel-head">
            <div className="heading-icon">
              <ArrowDownLeft size={21} />
              <h2>Devoluções previstas</h2>
            </div>
          </div>
          {data.overdue > 0 && (
            <div className="late-note">
              <Clock3 size={15} />
              {data.overdue} {data.overdue === 1 ? 'devolução em atraso' : 'devoluções em atraso'}
            </div>
          )}
          {data.returns.length ? (
            <div className="agenda-items">
              {data.returns.map((r) => (
                <button className="return-row" onClick={() => inspect(r)} key={r.id}>
                  <span className="return-top">
                    <strong>{r.equipment.name}</strong>
                    <Badge rental={r} />
                  </span>
                  <small>{r.customer.name}</small>
                  <span className="time">{when(r.endsAt)}</span>
                </button>
              ))}
            </div>
          ) : (
            <Blank>Nenhuma devolução pendente.</Blank>
          )}
        </section>
      </div>
    </>
  );
}
