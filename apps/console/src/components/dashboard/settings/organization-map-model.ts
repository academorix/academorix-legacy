/*
 * Organization → Map, the view model (R1-107, CTO brief 26 Nov), pure: no React, no router, no
 * aliases. It reads the server's `GET /account/map` answer (the academies in the caller's reach,
 * already filtered by the server) and arranges it for the map surface: every academy is a numbered
 * row in the list, including those with no pin; every branch with a stored pin is a pin carrying
 * its academy's number and name (the name is written beside the pin, never colour alone). Nothing
 * is geocoded here and nothing is hidden or added that the server did not send.
 */

export interface MapAnswer {
  organization: { id: string; name: string };
  academies: readonly {
    tenantId: string;
    name: string;
    dataRegion: string;
    branches: readonly {
      scopeId: string;
      name: string;
      city: string;
      location: { lat: number; lng: number } | null;
    }[];
  }[];
}

export interface MapBranchRow {
  scopeId: string;
  name: string;
  city: string;
  pinned: boolean;
}

export interface MapAcademyRow {
  tenantId: string;
  /** 1-based, in the server's order: the number on the row and on the academy's pins. */
  number: number;
  name: string;
  dataRegion: string;
  branches: MapBranchRow[];
  /** Branches with a stored pin. */
  pinned: number;
  /** The first pinned branch: where choosing the row flies to; null = not on the map. */
  firstPinId: string | null;
}

export interface MapPin {
  /** The branch's scope id. */
  id: string;
  tenantId: string;
  /** The academy's number. */
  number: number;
  /** The academy's name: the label beside the pin. */
  academyName: string;
  branchName: string;
  city: string;
  location: { lat: number; lng: number };
}

export interface MapView {
  organizationName: string;
  rows: MapAcademyRow[];
  pins: MapPin[];
  /** Academies with no pinned branch (in the list, not on the map). */
  unpinned: number;
}

export function mapView(answer: MapAnswer): MapView {
  const rows: MapAcademyRow[] = [];
  const pins: MapPin[] = [];
  answer.academies.forEach((a, i) => {
    const number = i + 1;
    const branches = a.branches.map((b) => ({
      scopeId: b.scopeId,
      name: b.name,
      city: b.city,
      pinned: b.location !== null,
    }));
    for (const b of a.branches)
      if (b.location)
        pins.push({
          id: b.scopeId,
          tenantId: a.tenantId,
          number,
          academyName: a.name,
          branchName: b.name,
          city: b.city,
          location: b.location,
        });
    const firstPin = a.branches.find((b) => b.location !== null);
    rows.push({
      tenantId: a.tenantId,
      number,
      name: a.name,
      dataRegion: a.dataRegion,
      branches,
      pinned: branches.filter((b) => b.pinned).length,
      firstPinId: firstPin ? firstPin.scopeId : null,
    });
  });
  return {
    organizationName: answer.organization.name,
    rows,
    pins,
    unpinned: rows.filter((r) => r.pinned === 0).length,
  };
}

/** The academy a pin belongs to; null for a pin id the view does not hold. */
export function academyOfPin(view: MapView, pinId: string | null): string | null {
  if (!pinId) return null;
  return view.pins.find((p) => p.id === pinId)?.tenantId ?? null;
}
