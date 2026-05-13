import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, Plus, Receipt, User, DollarSign, Calendar, Tag, Trash2, Home, BarChart2, Repeat, LogOut, Globe, Edit2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db, handleFirestoreError, OperationType, googleProvider } from './firebase';
import { signInWithPopup, onAuthStateChanged, signOut, User as FirebaseUser } from 'firebase/auth';
import { collection, onSnapshot, doc, setDoc, deleteDoc, updateDoc, query, serverTimestamp } from 'firebase/firestore';

// --- Types ---

interface CustomCategory {
  id: string;
  name: string;
  budget: number;
  ownerId: string;
}

const DEFAULT_CATEGORIES = [
  'Food & Groceries',
  'Transport',
  'Housing & Utilities',
  'Entertainment',
  'Other',
  'Handling Fees'
];

type RecurringInterval = 'none' | 'weekly' | 'monthly' | 'yearly';

interface Expense {
  id: string;
  amount: number;
  currency: string;
  exchangeRateToEUR: number;
  category: string;
  description: string;
  date: string;
  payer: string;
  isRecurring: boolean;
  recurringInterval: RecurringInterval;
  lastProcessedDate: string;
  ownerId: string;
  createdAt?: any;
  updatedAt?: any;
}

const COMMON_PAYERS = ['Alice', 'Bob', 'Shared'];

// Currencies
const CURRENCIES = ['EUR', 'USD', 'GBP', 'CHF'];

// Helper to add days/months
function getNextDate(dateStr: string, interval: RecurringInterval): Date | null {
  if (interval === 'none') return null;
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  if (interval === 'weekly') d.setDate(d.getDate() + 7);
  else if (interval === 'monthly') d.setMonth(d.getMonth() + 1);
  else if (interval === 'yearly') d.setFullYear(d.getFullYear() + 1);
  return d;
}

const fetchExchangeRate = async (fromCurrency: string): Promise<number> => {
  if (fromCurrency === 'EUR') return 1;

  const fallbackRates: Record<string, number> = {
    'USD': 1.07,
    'GBP': 0.85,
    'CHF': 0.93
  };

  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/EUR`);
    if (!res.ok) {
      console.warn(`Exchange rate API returned ${res.status}, using fallback rate`);
      return fallbackRates[fromCurrency] || 1;
    }
    const data = await res.json();
    const rate = data.rates[fromCurrency];
    if (rate && typeof rate === 'number' && rate > 0) {
      return rate;
    }
    console.warn(`Invalid rate for ${fromCurrency}, using fallback`);
    return fallbackRates[fromCurrency] || 1;
  } catch (e) {
    console.error("Failed to fetch exchange rate", e);
    return fallbackRates[fromCurrency] || 1;
  }
};

let attemptedCategoriesInit = false;
const attemptedMigrations = new Set<string>();
const processingRecurring = new Set<string>(); // Prevent concurrent processing

export default function App() {
  const { t, i18n } = useTranslation();
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<CustomCategory[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  // New Expense Form State
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<string>('Food & Groceries');
  const [payer, setPayer] = useState(COMMON_PAYERS[0]);
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringInterval, setRecurringInterval] = useState<RecurringInterval>('monthly');
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [editingExpenseId, setEditingExpenseId] = useState<string | null>(null);

  // Filter and Sort State
  const [filterCategory, setFilterCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<'date' | 'amount'>('date');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!user) {
      setExpenses([]);
      setCategories([]);
      return;
    }

    const catRef = collection(db, 'users', user.uid, 'categories');
    const unsubscribeCats = onSnapshot(catRef, (snapshot) => {
      if (snapshot.empty && !attemptedCategoriesInit) {
         attemptedCategoriesInit = true;
         DEFAULT_CATEGORIES.forEach(name => {
             const newId = crypto.randomUUID();
             setDoc(doc(db, 'users', user.uid, 'categories', newId), {
                name,
                budget: 0,
                ownerId: user.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
             }).catch(console.error);
         });
      } else {
         const catsData = snapshot.docs.map(doc => ({id: doc.id, ...doc.data()} as CustomCategory));
         setCategories(catsData);
      }
    }, (err) => handleFirestoreError(err, OperationType.LIST, `users/${user.uid}/categories`));

    const expensesRef = collection(db, 'users', user.uid, 'expenses');
    const q = query(expensesRef);
    const unsubscribeExpenses = onSnapshot(q, (snapshot) => {
      const expensesData: Expense[] = [];
      snapshot.docs.forEach(document => {
        const data = document.data();
        let needsMigration = false;
        
        if (data.isRecurring === undefined) { data.isRecurring = false; needsMigration = true; }
        if (data.recurringInterval === undefined) { data.recurringInterval = 'none'; needsMigration = true; }
        if (data.lastProcessedDate === undefined) { data.lastProcessedDate = ''; needsMigration = true; }
        if (data.exchangeRateToEUR === undefined) { data.exchangeRateToEUR = 1; needsMigration = true; }
        if (data.currency === undefined) { data.currency = 'EUR'; needsMigration = true; }

        if (needsMigration && !attemptedMigrations.has(document.id)) {
            attemptedMigrations.add(document.id);
            const updates: any = {
                isRecurring: data.isRecurring,
                recurringInterval: data.recurringInterval,
                lastProcessedDate: data.lastProcessedDate,
                exchangeRateToEUR: data.exchangeRateToEUR,
                currency: data.currency,
                updatedAt: serverTimestamp()
            };
            if (!data.createdAt) {
                updates.createdAt = serverTimestamp();
            }
            if (!data.ownerId) {
                updates.ownerId = user.uid;
            }
            updateDoc(doc(db, 'users', user.uid, 'expenses', document.id), updates).catch(e => console.error("Migration error:", e));
        }

        expensesData.push({
            id: document.id,
            ...data
        } as Expense);
      });

      setExpenses(expensesData);
      
      // Process recursions
      processRecurringExpenses(expensesData, user.uid);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/expenses`);
    });

    return () => {
      unsubscribeExpenses();
      unsubscribeCats();
    };
  }, [user]);

  const processRecurringExpenses = async (userExpenses: Expense[], uid: string) => {
    const today = new Date();
    today.setHours(0,0,0,0);

    for (const exp of userExpenses) {
      if (exp.isRecurring && exp.recurringInterval !== 'none') {
        // Skip if already processing this expense
        if (processingRecurring.has(exp.id)) {
          continue;
        }

        let lastProc = new Date(exp.lastProcessedDate);
        if (isNaN(lastProc.getTime())) {
          lastProc = new Date(exp.date);
        }

        let nextDate = getNextDate(lastProc.toISOString().split('T')[0], exp.recurringInterval);

        // Only process if there's actually a date to generate
        if (!nextDate || nextDate > today) {
          continue;
        }

        // Mark as processing
        processingRecurring.add(exp.id);

        let generated = false;
        let finalLastProcDateStr = exp.lastProcessedDate;

        // Fetch fresh rate once for all generated instances of this run
        let currentRate = exp.exchangeRateToEUR;
        if (exp.currency !== 'EUR') {
           currentRate = await fetchExchangeRate(exp.currency);
        }

        while (nextDate && nextDate <= today) {
          const nextDateStr = nextDate.toISOString().split('T')[0];

          // Generate new expense
          const newId = crypto.randomUUID();
          try {
             await setDoc(doc(db, 'users', uid, 'expenses', newId), {
               amount: exp.amount,
               currency: exp.currency,
               exchangeRateToEUR: currentRate,
               category: exp.category,
               description: exp.description,
               date: nextDateStr,
               payer: exp.payer,
               isRecurring: false,
               recurringInterval: 'none',
               lastProcessedDate: '',
               ownerId: uid,
               createdAt: serverTimestamp(),
               updatedAt: serverTimestamp()
             });
             generated = true;
             finalLastProcDateStr = nextDateStr;
          } catch(e) {
             console.error("Failed generating recurring", e);
             break;
          }
          nextDate = getNextDate(nextDateStr, exp.recurringInterval);
        }

        if (generated) {
           try {
              await updateDoc(doc(db, 'users', uid, 'expenses', exp.id), {
                lastProcessedDate: finalLastProcDateStr,
                updatedAt: serverTimestamp()
              });
           } catch(e) {
             console.error("Failed to update parent recurrence date", e);
           }
        }

        // Remove from processing set
        processingRecurring.delete(exp.id);
      }
    }
  };

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      console.error("Login failed:", error);
    }
  };
  
  const handleLogout = async () => {
    await signOut(auth);
  };

  const handleScan = () => {
    setIsScanning(true);
    // Simulate OCR processing
    setTimeout(() => {
      setIsScanning(false);
      setAmount('32.90');
      setCurrency('EUR');
      setDescription('Dinner at Luigi\'s');
      setCategory('Food & Groceries');
      setShowAddModal(true);
    }, 2000);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || isNaN(Number(amount)) || !user) return;

    try {
      const rate = await fetchExchangeRate(currency);
      const expenseId = editingExpenseId || crypto.randomUUID();

      const expenseData = {
        amount: Number(amount),
        currency,
        exchangeRateToEUR: rate,
        category,
        description: description || 'No description',
        date: selectedDate,
        payer,
        isRecurring,
        recurringInterval: isRecurring ? recurringInterval : 'none',
        lastProcessedDate: isRecurring ? selectedDate : '',
        ownerId: user.uid,
        updatedAt: serverTimestamp()
      };

      if (editingExpenseId) {
        // Update existing expense
        await updateDoc(doc(db, 'users', user.uid, 'expenses', expenseId), expenseData);
      } else {
        // Create new expense
        await setDoc(doc(db, 'users', user.uid, 'expenses', expenseId), {
          ...expenseData,
          createdAt: serverTimestamp()
        });
      }

      setShowAddModal(false);
      resetForm();
    } catch (error) {
      handleFirestoreError(error, editingExpenseId ? OperationType.UPDATE : OperationType.CREATE, `users/${user.uid}/expenses`);
    }
  };

  const resetForm = () => {
    setAmount('');
    setDescription('');
    setCategory('Food & Groceries');
    setPayer(COMMON_PAYERS[0]);
    setIsRecurring(false);
    setRecurringInterval('monthly');
    setCurrency('EUR');
    setSelectedDate(new Date().toISOString().split('T')[0]);
    setEditingExpenseId(null);
  };

  const handleEdit = (expense: Expense) => {
    setAmount(expense.amount.toString());
    setCurrency(expense.currency);
    setDescription(expense.description);
    setCategory(expense.category);
    setPayer(expense.payer);
    setIsRecurring(expense.isRecurring);
    setRecurringInterval(expense.recurringInterval);
    setSelectedDate(expense.date);
    setEditingExpenseId(expense.id);
    setShowAddModal(true);
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'expenses', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/expenses/${id}`);
    }
  };

  // Filter and sort expenses
  const filteredAndSortedExpenses = expenses
    .filter(e => filterCategory === 'All' || e.category === filterCategory)
    .sort((a, b) => {
      if (sortBy === 'date') {
        const comparison = new Date(a.date).getTime() - new Date(b.date).getTime();
        return sortOrder === 'asc' ? comparison : -comparison;
      } else {
        // Sort by amount (in EUR for comparison)
        const aEUR = a.currency === 'EUR' ? a.amount : (a.amount * (a.exchangeRateToEUR || 1));
        const bEUR = b.currency === 'EUR' ? b.amount : (b.amount * (b.exchangeRateToEUR || 1));
        const comparison = aEUR - bEUR;
        return sortOrder === 'asc' ? comparison : -comparison;
      }
    });

  const totalExpensesEUR = expenses.reduce((sum, e) => {
     const valInEur = e.currency === 'EUR' ? e.amount : (e.amount * (e.exchangeRateToEUR || 1));
     return sum + valInEur;
  }, 0);

  const handleChangeLanguage = () => {
    const langs = ['en', 'de', 'hr'];
    const nextLang = langs[(langs.indexOf(i18n.language) + 1) % langs.length];
    i18n.changeLanguage(nextLang);
  };

  if (authLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-gray-50 text-gray-400">Loading...</div>;
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-3xl shadow-xl max-w-md w-full text-center space-y-6">
           <div className="mx-auto bg-blue-100 text-blue-600 w-16 h-16 rounded-full flex items-center justify-center mb-4">
             <Receipt size={32} />
           </div>
           <h1 className="text-2xl font-bold text-gray-900">{t('dashboard_title')}</h1>
           <p className="text-gray-500">{t('tagline')}</p>
           <button
             onClick={handleLogin}
             className="w-full bg-blue-600 text-white font-semibold py-3 px-4 rounded-xl hover:bg-blue-700 transition"
           >
             {t('sign_in_google')}
           </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col font-sans text-slate-900">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 px-6 py-4 sticky top-0 z-10 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="bg-blue-600 p-2 rounded-xl text-white">
            <Receipt size={24} />
          </div>
          <h1 className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-600 to-indigo-600">
            J@€O$
          </h1>
        </div>
        <div className="flex gap-3 items-center">
          <button onClick={handleChangeLanguage} className="bg-gray-100 text-gray-600 px-3 py-1.5 rounded-xl text-sm font-medium hover:bg-gray-200 transition flex items-center gap-2">
            <Globe size={16} /> {i18n.language.toUpperCase()}
          </button>
          <button 
            onClick={handleScan}
            disabled={isScanning}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl font-medium transition-all ${
              isScanning 
                ? 'bg-blue-100 text-blue-400 cursor-wait' 
                : 'bg-blue-50 text-blue-600 hover:bg-blue-100 active:scale-95'
            }`}
          >
            {isScanning ? (
               <motion.div animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
                 <Camera size={20} />
               </motion.div>
            ) : (
              <Camera size={20} />
            )}
            <span className="hidden sm:inline">{isScanning ? t('scanning') : t('scan_invoice')}</span>
          </button>
          <button 
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-xl font-medium hover:bg-blue-700 active:scale-95 transition-all shadow-sm shadow-blue-200"
          >
            <Plus size={20} />
            <span className="hidden sm:inline">{t('add_manual')}</span>
          </button>
          <button onClick={handleLogout} className="text-gray-400 hover:text-gray-600 p-2" title="Log out">
            <LogOut size={20} />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-4xl mx-auto p-4 sm:p-6 lg:p-8 space-y-8">
        
        {/* Summary Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm flex flex-col gap-1 relative overflow-hidden">
             <div className="absolute top-0 right-0 p-4 opacity-5">
               <DollarSign size={64} />
             </div>
             <p className="text-sm font-medium text-gray-500">{t('total_expenses')}</p>
             <h2 className="text-3xl font-bold text-gray-900">€{totalExpensesEUR.toFixed(2)}</h2>
          </div>
          {COMMON_PAYERS.filter(p => p !== 'Shared').map(p => {
             const userTotal = expenses.filter(e => e.payer === p).reduce((sum, e) => {
               const valInEur = e.currency === 'EUR' ? e.amount : (e.amount * (e.exchangeRateToEUR || 1));
               return sum + valInEur;
             }, 0);
             return (
               <div key={p} className="bg-white rounded-2xl p-5 border border-gray-100 shadow-sm flex flex-col gap-1 relative overflow-hidden">
                 <div className="absolute top-0 right-0 p-4 opacity-5">
                   <User size={64} />
                 </div>
                 <p className="text-sm font-medium text-gray-500">{p}'s Total (EUR eq.)</p>
                 <h2 className="text-2xl font-bold text-gray-900">€{userTotal.toFixed(2)}</h2>
               </div>
             )
          })}
        </section>

        {/* Budgets Section */}
        <section>
           <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold text-gray-800">{t('budgets')}</h3>
              <button
                 onClick={() => setShowBudgetModal(true)}
                 className="text-sm font-medium text-blue-600 hover:text-blue-800 flex items-center gap-1"
              >
                 {t('manage_budgets')}
              </button>
           </div>
           
           <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {categories.filter(c => c.budget > 0).map(c => {
                 const thisMonth = new Date().getMonth();
                 const thisYear = new Date().getFullYear();
                 const spent = expenses.filter(e => {
                     const ed = new Date(e.date);
                     return e.category === c.name && ed.getMonth() === thisMonth && ed.getFullYear() === thisYear;
                 }).reduce((sum, e) => sum + (e.currency === 'EUR' ? e.amount : e.amount * (e.exchangeRateToEUR || 1)), 0);
                 
                 const percent = Math.min(100, Math.max(0, (spent / c.budget) * 100));
                 const overBudget = spent > c.budget;
                 
                 return (
                     <div key={c.id} className={`p-4 rounded-2xl border shadow-sm ${overBudget ? 'bg-red-50 border-red-200' : 'bg-white border-gray-100'}`}>
                         <div className="flex justify-between items-center mb-2">
                            <span className={`font-semibold ${overBudget ? 'text-red-900' : 'text-gray-800'}`}>
                               {c.name === 'Handling Fees' ? t('category_handling') : c.name}
                            </span>
                            <span className="text-sm font-medium text-gray-500">€{spent.toFixed(2)} / €{c.budget}</span>
                         </div>
                         <div className="h-2 w-full bg-gray-200 rounded-full overflow-hidden">
                            <div 
                               className={`h-full rounded-full transition-all ${overBudget ? 'bg-red-500' : (percent > 85 ? 'bg-orange-500' : 'bg-blue-500')}`}
                               style={{ width: `${percent}%` }}
                            />
                         </div>
                         {overBudget && <p className="text-xs text-red-600 font-medium mt-2">{t('over_budget')} €{(spent - c.budget).toFixed(2)}</p>}
                     </div>
                 )
              })}
              {categories.filter(c => c.budget > 0).length === 0 && (
                  <div className="col-span-full p-4 border border-dashed border-gray-200 rounded-2xl text-center text-gray-400">
                      {t('no_budgets')}
                  </div>
              )}
           </div>
        </section>

        {/* Expenses List */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-gray-800">{t('expenses')}</h3>
          </div>

          {/* Filters and Sorting */}
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4 mb-4 flex flex-col sm:flex-row gap-4 items-start sm:items-center">
            <div className="flex-1">
              <label className="text-xs font-medium text-gray-500 mb-1 block">{t('filter_by_category')}</label>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="w-full sm:w-auto border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
              >
                <option value="All">{t('all_categories')}</option>
                {categories.map(c => (
                  <option key={c.id} value={c.name}>
                    {c.name === 'Handling Fees' ? t('category_handling') : c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex-1">
              <label className="text-xs font-medium text-gray-500 mb-1 block">{t('sort_by')}</label>
              <div className="flex gap-2">
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'date' | 'amount')}
                  className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                >
                  <option value="date">{t('sort_date')}</option>
                  <option value="amount">{t('sort_amount')}</option>
                </select>
                <select
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as 'asc' | 'desc')}
                  className="border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none"
                >
                  <option value="desc">{sortBy === 'date' ? t('sort_newest') : t('sort_highest')}</option>
                  <option value="asc">{sortBy === 'date' ? t('sort_oldest') : t('sort_lowest')}</option>
                </select>
              </div>
            </div>
          </div>
          
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
             {filteredAndSortedExpenses.length === 0 ? (
               <div className="p-12 pl flex flex-col items-center justify-center text-gray-400">
                 <Receipt size={48} className="mb-4 opacity-20" />
                 <p>{expenses.length === 0 ? t('no_expenses') : t('no_filter_match')}</p>
               </div>
             ) : (
               <ul className="divide-y divide-gray-50">
                 <AnimatePresence>
                   {filteredAndSortedExpenses.map(expense => (
                     <motion.li 
                       key={expense.id}
                       initial={{ opacity: 0, y: 10 }}
                       animate={{ opacity: 1, y: 0 }}
                       exit={{ opacity: 0, x: -20 }}
                       className="p-4 sm:p-5 flex items-center justify-between hover:bg-gray-50 transition-colors group relative"
                     >
                       <div className="flex items-center gap-4">
                         <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center flex-shrink-0">
                           <CategoryIcon category={expense.category} />
                         </div>
                         <div>
                           <p className="font-semibold text-gray-900 flex items-center gap-2">
                             {expense.description}
                             {expense.isRecurring && <span title="Recurring expense template"><Repeat size={14} className="text-blue-500" /></span>}
                           </p>
                           <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-gray-500">
                             <span className="flex items-center gap-1"><Calendar size={12}/> {expense.date}</span>
                             <span className="flex items-center gap-1"><Tag size={12}/> {expense.category === 'Handling Fees' ? t('category_handling') : expense.category}</span>
                             <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-medium border border-indigo-100">
                               <User size={12}/> {t('paid_by')} {expense.payer}
                             </span>
                           </div>
                         </div>
                       </div>
                       
                       <div className="flex items-center gap-4">
                         <div className="text-right">
                           <p className="font-bold text-lg text-gray-900">
                              {expense.amount.toFixed(2)} {expense.currency}
                           </p>
                           {expense.currency !== 'EUR' && (
                             <p className="text-xs text-gray-400">≈ €{(expense.amount * expense.exchangeRateToEUR).toFixed(2)}</p>
                           )}
                         </div>
                         <div className="flex items-center gap-2">
                           <button
                             onClick={() => handleEdit(expense)}
                             className="text-gray-300 hover:text-blue-500 transition-colors opacity-0 group-hover:opacity-100 hidden sm:block p-2"
                             title={t('edit')}
                           >
                             <Edit2 size={18} />
                           </button>
                           <button
                             onClick={() => handleDelete(expense.id)}
                             className="text-gray-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100 hidden sm:block p-2"
                             title="Delete"
                           >
                             <Trash2 size={18} />
                           </button>
                         </div>
                       </div>
                     </motion.li>
                   ))}
                 </AnimatePresence>
               </ul>
             )}
          </div>
        </section>

      </main>

      {/* Add Expense Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center overflow-y-auto pt-10 pb-10">
            <motion.div 
              initial={{ opacity: 0 }} 
              animate={{ opacity: 1 }} 
              exit={{ opacity: 0 }}
              onClick={() => setShowAddModal(false)}
              className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
            />
            
            <motion.div 
              initial={{ opacity: 0, y: 100, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 100, scale: 0.95 }}
              transition={{ type: "spring", bounce: 0, duration: 0.4 }}
              className="relative w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden my-auto"
            >
              <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                <h2 className="text-xl font-bold text-gray-900">{editingExpenseId ? t('edit_expense') : t('record_expense')}</h2>
                <button type="button" onClick={() => setShowAddModal(false)} className="text-gray-400 hover:bg-gray-100 rounded-full p-2">✕</button>
              </div>
              
              <form onSubmit={handleAddExpense} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
                
                {/* Amount, Currency & Description */}
                <div className="flex gap-4 items-end">
                  <div className="w-1/3">
                    <label className="block text-sm font-medium text-gray-700 mb-1">{t('amount')}</label>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={amount}
                      onChange={e => setAmount(e.target.value)}
                      className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-lg font-semibold"
                      placeholder="0.00"
                    />
                  </div>
                  <div className="w-1/4">
                    <label className="block text-sm font-medium text-gray-700 mb-1">{t('currency')}</label>
                    <select 
                      value={currency}
                      onChange={e => setCurrency(e.target.value)}
                      className="w-full border border-gray-300 rounded-xl px-4 py-3 bg-white focus:ring-2 focus:ring-blue-500 outline-none text-lg"
                    >
                      {CURRENCIES.map(c => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                </div>

                <div>
                   <label className="block text-sm font-medium text-gray-700 mb-1">{t('description')}</label>
                   <input
                     type="text"
                     required
                     value={description}
                     onChange={e => setDescription(e.target.value)}
                     className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-lg"
                     placeholder={t('description_placeholder')}
                   />
                </div>

                {/* Date Picker */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">{t('date')}</label>
                  <input
                    type="date"
                    required
                    value={selectedDate}
                    onChange={e => setSelectedDate(e.target.value)}
                    className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-lg"
                  />
                </div>

                {/* First Class Payer Selection */}
                <div>
                  <label className="block text-sm font-bold text-indigo-900 mb-2 flex items-center gap-2">
                    <User size={16} /> {t('who_paid')}
                  </label>
                  <div className="flex gap-2">
                    {COMMON_PAYERS.map(p => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPayer(p)}
                        className={`flex-1 py-3 px-4 rounded-xl border-2 font-medium transition-all ${
                          payer === p 
                            ? 'border-indigo-600 bg-indigo-600 text-white shadow-md shadow-indigo-200' 
                            : 'border-gray-200 text-gray-600 hover:border-indigo-300 hover:bg-indigo-50'
                        }`}
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Category Selection */}
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">{t('category')}</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {categories.map(c => (
                      <button
                         key={c.id}
                         type="button"
                         onClick={() => setCategory(c.name)}
                         className={`py-2 px-3 rounded-lg border text-sm font-medium transition-colors flex items-center gap-2 ${
                           category === c.name 
                             ? 'border-blue-600 bg-blue-50 text-blue-700' 
                             : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                         }`}
                      >
                        <CategoryIcon category={c.name} size={14} />
                        <span className="truncate">{c.name === 'Handling Fees' ? t('category_handling') : c.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Recurring Options */}
                <div className="bg-blue-50 p-4 rounded-xl border border-blue-100">
                  <div className="flex flex-col gap-3">
                    <label className="flex items-center gap-3 cursor-pointer">
                       <input 
                         type="checkbox"
                         checked={isRecurring}
                         onChange={(e) => setIsRecurring(e.target.checked)}
                         className="w-5 h-5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                       />
                       <span className="text-blue-900 font-medium flex items-center gap-2"><Repeat size={16} /> {t('recurring_expense')}</span>
                    </label>
                    
                    {isRecurring && (
                      <div className="pl-8 flex items-center gap-3 animate-in fade-in slide-in-from-top-2">
                         <span className="text-sm text-blue-800">{t('repeats')}</span>
                         <select
                           value={recurringInterval}
                           onChange={(e) => setRecurringInterval(e.target.value as RecurringInterval)}
                           className="border-gray-300 rounded-lg py-2 pl-3 pr-8 text-sm focus:ring-blue-500 bg-white"
                         >
                           <option value="weekly">{t('weekly')}</option>
                           <option value="monthly">{t('monthly')}</option>
                           <option value="yearly">{t('yearly')}</option>
                         </select>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-4 border-t border-gray-100 flex gap-3 pb-2">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="flex-1 py-3 px-4 rounded-xl font-medium text-gray-700 bg-gray-100 hover:bg-gray-200 transition-colors"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    type="submit"
                    className="flex-1 py-3 px-4 rounded-xl font-medium text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-200 transition-colors"
                  >
                    {t('save_expense')}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Budget Management Modal */}
      <AnimatePresence>
        {showBudgetModal && user && (
            <BudgetManager 
               categories={categories} 
               onClose={() => setShowBudgetModal(false)} 
               userId={user.uid}
            />
        )}
      </AnimatePresence>
    </div>
  );
}

function BudgetManager({ categories, onClose, userId }: { categories: CustomCategory[], onClose: () => void, userId: string }) {
  const { t } = useTranslation();
  const [newCatName, setNewCatName] = useState('');
  
  const handleUpdate = async (id: string, budgetStr: string) => {
    const b = Number(budgetStr);
    if (isNaN(b) || b < 0) return;
    try {
      await updateDoc(doc(db, 'users', userId, 'categories', id), {
        budget: b,
        updatedAt: serverTimestamp()
      });
    } catch(e) {
      handleFirestoreError(e, OperationType.UPDATE, `users/${userId}/categories/${id}`);
    }
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
       const newId = crypto.randomUUID();
       await setDoc(doc(db, 'users', userId, 'categories', newId), {
          name: newCatName.trim(),
          budget: 0,
          ownerId: userId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
       });
       setNewCatName('');
    } catch(e) {
      handleFirestoreError(e, OperationType.CREATE, `users/${userId}/categories`);
    }
  };

  const handleDelete = async (id: string) => {
    try {
       await deleteDoc(doc(db, 'users', userId, 'categories', id));
    } catch(e) {
       handleFirestoreError(e, OperationType.DELETE, `users/${userId}/categories/${id}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto px-4">
      <motion.div 
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
      />
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        className="relative w-full max-w-md bg-white rounded-3xl shadow-2xl p-6 overflow-hidden max-h-[80vh] flex flex-col"
      >
        <div className="flex justify-between items-center mb-6">
          <h2 className="text-xl font-bold text-gray-900">{t('manage_budgets')}</h2>
          <button onClick={onClose} className="text-gray-400 hover:bg-gray-100 rounded-full p-2">✕</button>
        </div>
        
        <div className="flex-1 overflow-y-auto pr-2 space-y-4">
           {categories.map(c => (
              <div key={c.id} className="flex items-center gap-3 bg-gray-50 p-3 rounded-xl">
                 <div className="flex-1 font-medium text-gray-800">{c.name}</div>
                 <div className="flex items-center gap-2">
                    <span className="text-gray-500">€</span>
                    <input 
                      type="number"
                      min="0"
                      step="1"
                      defaultValue={c.budget}
                      onBlur={(e) => handleUpdate(c.id, e.target.value)}
                      className="w-20 border border-gray-300 rounded-lg px-2 py-1 text-right focus:ring-2 focus:ring-blue-500 outline-none"
                    />
                 </div>
                 <button onClick={() => handleDelete(c.id)} className="text-red-400 hover:bg-red-50 p-1.5 rounded-lg ml-1" title="Delete category">
                    <Trash2 size={16} />
                 </button>
              </div>
           ))}
        </div>
        
        <form onSubmit={handleAdd} className="mt-6 flex gap-2 border-t border-gray-100 pt-6">
           <input
              type="text"
              value={newCatName}
              onChange={e => setNewCatName(e.target.value)}
              placeholder={t('new_category_name')}
              className="flex-1 border border-gray-300 rounded-xl px-4 py-2 focus:ring-2 focus:ring-blue-500 outline-none"
           />
           <button type="submit" className="bg-blue-600 text-white px-4 py-2 rounded-xl font-medium hover:bg-blue-700">{t('add')}</button>
        </form>
      </motion.div>
    </div>
  );
}

function CategoryIcon({ category, size = 20 }: { category: string, size?: number }) {
  switch (category) {
    case 'Food & Groceries': return <Receipt size={size} />;
    case 'Transport': return <Tag size={size} />; 
    case 'Housing & Utilities': return <Home size={size} />;
    case 'Entertainment': return <Tag size={size} />;
    default: return <BarChart2 size={size} />;
  }
}
