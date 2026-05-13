import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  en: {
    translation: {
      "dashboard_title": "AI Invoice System",
      "scan_invoice": "Scan Invoice",
      "add_manual": "Add Manual",
      "budgets": "Monthly Budgets",
      "manage_budgets": "Manage Budgets",
      "expenses": "Recent Expenses",
      "no_expenses": "No expenses yet.",
      "over_budget": "Over budget by",
      "no_budgets": "No budgets set. Click 'Manage Budgets' to set one up.",
      "category_handling": "Handling Fees",
      "tagline": "Your digital household ledger with OCR and recurring transactions.",
      "sign_in_google": "Sign in with Google",
      "total_expenses": "Total Expenses",
      "record_expense": "Record Expense",
      "amount": "Amount",
      "currency": "Currency",
      "description": "Description",
      "description_placeholder": "What was it for?",
      "who_paid": "Who Paid?",
      "category": "Category",
      "recurring_expense": "Make this a recurring expense",
      "repeats": "Repeats:",
      "weekly": "Weekly",
      "monthly": "Monthly",
      "yearly": "Yearly",
      "cancel": "Cancel",
      "save_expense": "Save Expense",
      "new_category_name": "New category name",
      "add": "Add",
      "paid_by": "Paid by",
      "scanning": "Scanning...",
      "date": "Date",
      "edit_expense": "Edit Expense",
      "edit": "Edit"
    }
  },
  de: {
    translation: {
      "dashboard_title": "KI-Rechnungssystem",
      "scan_invoice": "Rechnung Scannen",
      "add_manual": "Manuell Hinzufügen",
      "budgets": "Monatliche Budgets",
      "manage_budgets": "Budgets Verwalten",
      "expenses": "Letzte Ausgaben",
      "no_expenses": "Noch keine Ausgaben.",
      "over_budget": "Budget überschritten um",
      "no_budgets": "Keine Budgets festgelegt. Klicken Sie auf 'Budgets Verwalten'.",
      "category_handling": "Bearbeitungsgebühr",
      "tagline": "Ihr digitales Haushaltsbuch mit OCR und wiederkehrenden Transaktionen.",
      "sign_in_google": "Mit Google anmelden",
      "total_expenses": "Gesamtausgaben",
      "record_expense": "Ausgabe Erfassen",
      "amount": "Betrag",
      "currency": "Währung",
      "description": "Beschreibung",
      "description_placeholder": "Wofür war es?",
      "who_paid": "Wer hat bezahlt?",
      "category": "Kategorie",
      "recurring_expense": "Zu einer wiederkehrenden Ausgabe machen",
      "repeats": "Wiederholt sich:",
      "weekly": "Wöchentlich",
      "monthly": "Monatlich",
      "yearly": "Jährlich",
      "cancel": "Abbrechen",
      "save_expense": "Ausgabe Speichern",
      "new_category_name": "Neuer Kategoriename",
      "add": "Hinzufügen",
      "paid_by": "Bezahlt von",
      "scanning": "Scannt...",
      "date": "Datum",
      "edit_expense": "Ausgabe Bearbeiten",
      "edit": "Bearbeiten"
    }
  },
  hr: {
    translation: {
      "dashboard_title": "Sustav AI Računa",
      "scan_invoice": "Skeniraj Račun",
      "add_manual": "Dodaj Ručno",
      "budgets": "Mjesečni Budžeti",
      "manage_budgets": "Upravljanje Budžetima",
      "expenses": "Nedavni Troškovi",
      "no_expenses": "Još nema troškova.",
      "over_budget": "Preko budžeta za",
      "no_budgets": "Nema postavljenih budžeta. Kliknite na 'Upravljanje Budžetima'.",
      "category_handling": "Naknada za Obradu",
      "tagline": "Vaš digitalni kućanski knjižica s OCR-om i ponavljajućim transakcijama.",
      "sign_in_google": "Prijavite se pomoću Googlea",
      "total_expenses": "Ukupni Troškovi",
      "record_expense": "Zabilježi Trošak",
      "amount": "Iznos",
      "currency": "Valuta",
      "description": "Opis",
      "description_placeholder": "Za što je bilo?",
      "who_paid": "Tko je platio?",
      "category": "Kategorija",
      "recurring_expense": "Učini ovo ponavljajućim troškom",
      "repeats": "Ponavlja se:",
      "weekly": "Tjedno",
      "monthly": "Mjesečno",
      "yearly": "Godišnje",
      "cancel": "Odustani",
      "save_expense": "Spremi Trošak",
      "new_category_name": "Naziv nove kategorije",
      "add": "Dodaj",
      "paid_by": "Platio",
      "scanning": "Skeniranje...",
      "date": "Datum",
      "edit_expense": "Uredi Trošak",
      "edit": "Uredi"
    }
  }
};

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: "en",
    fallbackLng: "en",
    interpolation: {
      escapeValue: false
    }
  });

export default i18n;
