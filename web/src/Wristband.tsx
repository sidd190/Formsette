import type { ReactNode } from "react";

export function Wristband({ img, name, sub, children }: { img: string; name: string; sub: string; children?: ReactNode }) {
  return (
    <div className="wristband">
      {img && <img src={img} alt="Your ticket QR code" />}
      <div>
        <b>{name}</b>
        <span>{sub}</span>
        {children}
      </div>
    </div>
  );
}
