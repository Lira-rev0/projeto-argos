import { useState } from 'react';
import { api, money, problem, when, type Rental } from './data';
import { AssetIcon, Badge, Dialog } from './ui';
export function RentalDetails({
  r,
  edit,
  close,
  done,
}: {
  r: Rental;
  edit: () => void;
  close: () => void;
  done: () => void;
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [cancel, setCancel] = useState(false);
  async function act(action: 'pickup' | 'return' | 'cancel') {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await api(
        'rentals/' + r.id + (action === 'cancel' ? '' : '/' + action),
        action === 'cancel' ? 'DELETE' : 'PATCH',
      );
      done();
    } catch (e) {
      setError(problem(e));
    } finally {
      setBusy(false);
    }
  }
  const pickupOpen =
    new Date(r.startsAt).getTime() <= Date.now() && Date.now() < new Date(r.endsAt).getTime();
  return (
    <Dialog
      title="Detalhes da reserva"
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="detail-body">
        <div className="detail-identity">
          <AssetIcon category={r.equipment.category} />
          <div>
            <strong>{r.equipment.name}</strong>
            <small>{r.equipment.code}</small>
          </div>
          <Badge rental={r} />
        </div>
        <dl>
          {[
            ['Cliente', r.customer.name],
            ['Retirada prevista', when(r.startsAt)],
            ['Devolução prevista', when(r.endsAt)],
            ['Diária contratada', money(r.rateAtRental)],
            ...(r.pickedUpAt ? [['Retirada realizada', when(r.pickedUpAt)]] : []),
            ...(r.returnedAt ? [['Devolução realizada', when(r.returnedAt)]] : []),
          ].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        {r.status === 'RESERVED' && !pickupOpen && (
          <p className="hint">A retirada pode ser registrada durante o período reservado.</p>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {cancel ? (
          <div className="confirm">
            <strong>Cancelar esta reserva e liberar o período?</strong>
            <div className="dialog-foot">
              <button className="secondary" disabled={busy} onClick={() => setCancel(false)}>
                Voltar
              </button>
              <button className="danger" disabled={busy} onClick={() => act('cancel')}>
                Confirmar cancelamento
              </button>
            </div>
          </div>
        ) : (
          <div className="detail-actions">
            {r.status === 'RESERVED' && (
              <>
                <button
                  className="text-btn danger-text"
                  disabled={busy}
                  onClick={() => setCancel(true)}
                >
                  Cancelar reserva
                </button>
                <button className="secondary" onClick={edit} disabled={busy}>
                  Editar
                </button>
                <button
                  className="primary"
                  disabled={!pickupOpen || busy}
                  onClick={() => act('pickup')}
                >
                  Registrar retirada
                </button>
              </>
            )}
            {r.status === 'OUT' && (
              <button className="primary" disabled={busy} onClick={() => act('return')}>
                Registrar devolução
              </button>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
