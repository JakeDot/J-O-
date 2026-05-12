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
      "category_handling": "Handling Fees"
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
      "category_handling": "Bearbeitungsgebühr"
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
      "category_handling": "Naknada za Obradu"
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
