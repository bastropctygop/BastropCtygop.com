import contactsData from "../data/contacts.json";

export interface ContactPerson {
  slug: string;
  name: string;
  label: string;
  groups: string[];
  leadershipOrder?: number;
  leadershipLabel?: string;
  precinct?: string;
}

export const contacts = contactsData as ContactPerson[];

export function contactHref(slug: string): string {
  return `/contact/?to=${encodeURIComponent(slug)}`;
}

export function contactBySlug(slug: string | null | undefined): ContactPerson | undefined {
  if (!slug) return undefined;
  return contacts.find((person) => person.slug === slug);
}

export function contactByName(name: string): ContactPerson | undefined {
  return contacts.find((person) => person.name === name);
}

export function contactByPrecinct(precinct: string): ContactPerson | undefined {
  return contacts.find((person) => person.precinct === precinct);
}

export function optionLabel(person: ContactPerson, group: string): string {
  if (group === "leadership" && person.leadershipLabel) {
    return `${person.name} — ${person.leadershipLabel}`;
  }
  if (group === "precinct" && person.precinct) {
    return `${person.name} — Precinct ${person.precinct} Chair`;
  }
  return `${person.name} — ${person.label}`;
}

export function contactsIn(group: string): ContactPerson[] {
  const list = contacts.filter((person) => person.groups.includes(group));
  if (group === "leadership") {
    return list.sort((a, b) => (a.leadershipOrder ?? 99) - (b.leadershipOrder ?? 99));
  }
  if (group === "precinct") {
    return list.sort((a, b) => (a.precinct ?? "").localeCompare(b.precinct ?? ""));
  }
  return list;
}
