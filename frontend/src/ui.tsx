import { useEffect, useRef, type ReactNode } from 'react';
import {
  Aperture,
  AudioLines,
  Box,
  Camera,
  Focus,
  Lightbulb,
  PackageOpen,
  Projector,
  X,
} from 'lucide-react';
import { categories, statuses, type Category, type Rental } from './data';
export const icons = {
  CAMERA: Camera,
  LENS: Focus,
  AUDIO: AudioLines,
  LIGHT: Lightbulb,
  PROJECTION: Projector,
  OTHER: Box,
};
export function Brand() {
  return (
    <span className="brand">
      <Aperture size={31} strokeWidth={1.8} />
      Acervo<span className="brand-period">.</span>
    </span>
  );
}
export function AssetIcon({ category }: { category: Category }) {
  const Icon = icons[category];
  return (
    <span className={'asset-icon ' + category} title={categories[category]}>
      <Icon size={20} />
    </span>
  );
}
export function Badge({ rental }: { rental: Rental }) {
  const late = rental.status === 'OUT' && new Date(rental.endsAt).getTime() < Date.now();
  return (
    <span className={'badge ' + (late ? 'LATE' : rental.status)}>
      {late ? 'Em atraso' : statuses[rental.status]}
    </span>
  );
}
export function Blank({ children }: { children: ReactNode }) {
  return (
    <div className="blank">
      <PackageOpen size={26} />
      <span>{children}</span>
    </div>
  );
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-head">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-btn" aria-label="Fechar" onClick={close}>
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
