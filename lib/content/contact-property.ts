/**
 * lib/content/contact-property.ts — words for a contact's subject property,
 * other properties and own fields (D95). Internal Command Center copy,
 * behind sign-in.
 */
import type { PropertyKind } from "@/lib/contacts/property";

export const contactPropertyCopy = {
  subject: {
    heading: "Subject property",
    note: "The home this loan was on. It's kept apart from where they live and get mail; calling hours and state rules use their mailing address.",
    none: "No subject property on file.",
    edit: "Edit the subject property",
    pen: "Edit the subject property",
    save: "Save the subject property",
    saved: "Subject property saved.",
    nothing: "Nothing changed.",
    clear: "Leave every box blank to remove it.",
  },
  other: {
    heading: "Other properties",
    note: "Any other home they own or owned: an investment, a second home, one they sold.",
    none: "None on file.",
    add: "Add a property",
    save: "Add this property",
    added: "Property added.",
    removed: "Property removed.",
    remove: "Remove",
    removeLabel: (where: string) => `Remove ${where}`,
    kind: "What it is",
  },
  kinds: {
    home: "Home",
    subject: "Subject property",
    investment: "Investment",
    second_home: "Second home",
    sold: "Sold",
    other: "Other",
  } satisfies Record<PropertyKind, string>,
  fields: { street: "Street", city: "City", state: "State", zip: "ZIP" },
  notSet: "Not set",
  details: {
    heading: "Your own fields",
    note: "Fields you added, on import (the + on Check columns) or here. Information only: never used to text, call or email.",
    edit: "Edit your own fields",
    newLabel: "New field name",
    newValue: "Its value",
    save: "Save your own fields",
    saved: "Your own fields saved.",
    blankRemoves: "Clear a value to remove that field.",
  },
  errors: {
    state: "That isn't a US state we know. Try the two-letter code, like AZ.",
    zip: "A ZIP is 5 digits, or 5 + 4 like 85262-1234.",
    kind: "Pick what this property is.",
    empty: "Type at least a street, city, state or ZIP.",
    full: (n: number) => `${n} other properties at most. Remove one first.`,
    label: "Give the field a name.",
    noValue: "Type a value for the new field.",
    value: "That value is too long (200 characters at most).",
    private: "Private data (Social Security numbers, birth dates, account numbers) is never kept here.",
    protected: "Contacts never keep age, race, sex, family status or other protected traits.",
  },
};
