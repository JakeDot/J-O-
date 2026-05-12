import React, { useState, useEffect } from 'react';
import { Camera, Plus, Receipt, User, DollarSign, Calendar, Tag, Trash2, Home, BarChart2, Repeat, LogOut } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db, handleFirestoreError, OperationType, googleProvider } from './firebase';
import { signInWithPopup, onAuthStateChanged, signOut, User as FirebaseUser } from 'firebase/auth';
import { collection, onSnapshot, doc, setDoc, deleteDoc, updateDoc, query, serverTimestamp } from 'firebase/firestore';

// --- Types ---

enum Category {
  FOOD = 'Food & Groceries',
  TRANSPORT = 'Transport',
  HOUSING = 'Housing & Utilities',
  ENTERTAINMENT = 'Entertainment',
  OTHER = 'Other'
}

type RecurringInterval = 'none' | 'weekly' | 'monthly' | 'yearly';

interface Expense {
  id: string;
  amount: number;
  currency: string;
  exchangeRateToEUR: number;
  category: Category;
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
  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/EUR`);
    const data = await res.json();
    const rate = data.rates[fromCurrency];
    if (rate) {
      return rate;
    }
  } catch (e) {
    console.error("Failed to fetch rate", e);
  }
  return 1; // Fallback
};

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  // New Expense Form State
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('EUR');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<Category>(Category.FOOD);
  const [payer, setPayer] = useState(COMMON_PAYERS[0]);
  const [isRecurring, setIsRecurring] = useState(false);
  const [recurringInterval, setRecurringInterval] = useState<RecurringInterval>('monthly');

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
      return;
    }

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

        if (needsMigration) {
            updateDoc(doc(db, 'users', user.uid, 'expenses', document.id), {
                isRecurring: data.isRecurring,
                recurringInterval: data.recurringInterval,
                lastProcessedDate: data.lastProcessedDate,
                exchangeRateToEUR: data.exchangeRateToEUR,
                currency: data.currency,
                updatedAt: serverTimestamp()
            }).catch(e => console.error("Migration error:", e));
        }

        expensesData.push({
            id: document.id,
            ...data
        } as Expense);
      });
      
      // Sort by date descending
      expensesData.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      setExpenses(expensesData);
      
      // Process recursions
      processRecurringExpenses(expensesData, user.uid);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/expenses`);
    });

    return () => unsubscribeExpenses();
  }, [user]);

  const processRecurringExpenses = async (userExpenses: Expense[], uid: string) => {
    const today = new Date();
    today.setHours(0,0,0,0);
    
    for (const exp of userExpenses) {
      if (exp.isRecurring && exp.recurringInterval !== 'none') {
        let lastProc = new Date(exp.lastProcessedDate);
        if (isNaN(lastProc.getTime())) {
          lastProc = new Date(exp.date);
        }
        
        let nextDate = getNextDate(lastProc.toISOString().split('T')[0], exp.recurringInterval);
        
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
          const newId = Math.random().toString(36).substr(2, 10);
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
      setCategory(Category.FOOD);
      setShowAddModal(true);
    }, 2000);
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!amount || isNaN(Number(amount)) || !user) return;

    try {
      const rate = await fetchExchangeRate(currency);
      const expenseId = Math.random().toString(36).substr(2, 10);
      const dateStr = new Date().toISOString().split('T')[0];
      
      const newExp = {
        amount: Number(amount),
        currency,
        exchangeRateToEUR: rate,
        category,
        description: description || 'No description',
        date: dateStr,
        payer,
        isRecurring,
        recurringInterval: isRecurring ? recurringInterval : 'none',
        lastProcessedDate: isRecurring ? dateStr : '',
        ownerId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };

      await setDoc(doc(db, 'users', user.uid, 'expenses', expenseId), newExp);

      setShowAddModal(false);
      resetForm();
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${user.uid}/expenses`);
    }
  };

  const resetForm = () => {
    setAmount('');
    setDescription('');
    setCategory(Category.FOOD);
    setPayer(COMMON_PAYERS[0]);
    setIsRecurring(false);
    setRecurringInterval('monthly');
    setCurrency('EUR');
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, 'users', user.uid, 'expenses', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `users/${user.uid}/expenses/${id}`);
    }
  };
  
  const totalExpensesEUR = expenses.reduce((sum, e) => {
     const valInEur = e.currency === 'EUR' ? e.amount : (e.amount / (e.exchangeRateToEUR || 1));
     return sum + valInEur;
  }, 0);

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
           <h1 className="text-2xl font-bold text-gray-900">Welcome to J@€O$</h1>
           <p className="text-gray-500">Your digital household ledger with OCR and recurring transactions.</p>
           <button 
             onClick={handleLogin}
             className="w-full bg-blue-600 text-white font-semibold py-3 px-4 rounded-xl hover:bg-blue-700 transition"
           >
             Sign in with Google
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
            <span className="hidden sm:inline">{isScanning ? 'Scanning...' : 'Scan Bill'}</span>
          </button>
          <button 
            onClick={() => setShowAddModal(true)}
            className="flex items-center gap-2 bg-blue-600 text-white px-4 py-2 rounded-xl font-medium hover:bg-blue-700 active:scale-95 transition-all shadow-sm shadow-blue-200"
          >
            <Plus size={20} />
            <span className="hidden sm:inline">Add Manual</span>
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
             <p className="text-sm font-medium text-gray-500">Total Expenses</p>
             <h2 className="text-3xl font-bold text-gray-900">€{totalExpensesEUR.toFixed(2)}</h2>
          </div>
          {COMMON_PAYERS.filter(p => p !== 'Shared').map(p => {
             const userTotal = expenses.filter(e => e.payer === p).reduce((sum, e) => {
               const valInEur = e.currency === 'EUR' ? e.amount : (e.amount / (e.exchangeRateToEUR || 1));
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

        {/* Expenses List */}
        <section>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-bold text-gray-800">Recent Transactions</h3>
          </div>
          
          <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
             {expenses.length === 0 ? (
               <div className="p-12 pl flex flex-col items-center justify-center text-gray-400">
                 <Receipt size={48} className="mb-4 opacity-20" />
                 <p>No expenses recorded yet.</p>
               </div>
             ) : (
               <ul className="divide-y divide-gray-50">
                 <AnimatePresence>
                   {expenses.map(expense => (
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
                             {expense.isRecurring && <Repeat size={14} className="text-blue-500" title="Recurring expense template"/>}
                           </p>
                           <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-gray-500">
                             <span className="flex items-center gap-1"><Calendar size={12}/> {expense.date}</span>
                             <span className="flex items-center gap-1"><Tag size={12}/> {expense.category}</span>
                             <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-medium border border-indigo-100">
                               <User size={12}/> Paid by {expense.payer}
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
                             <p className="text-xs text-gray-400">≈ €{(expense.amount / expense.exchangeRateToEUR).toFixed(2)}</p>
                           )}
                         </div>
                         <button 
                           onClick={() => handleDelete(expense.id)}
                           className="text-gray-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100 hidden sm:block p-2 text-red-400"
                         >
                           <Trash2 size={18} />
                         </button>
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
                <h2 className="text-xl font-bold text-gray-900">Record Expense</h2>
                <button type="button" onClick={() => setShowAddModal(false)} className="text-gray-400 hover:bg-gray-100 rounded-full p-2">✕</button>
              </div>
              
              <form onSubmit={handleAddExpense} className="p-6 space-y-6 max-h-[70vh] overflow-y-auto">
                
                {/* Amount, Currency & Description */}
                <div className="flex gap-4 items-end">
                  <div className="w-1/3">
                    <label className="block text-sm font-medium text-gray-700 mb-1">Amount</label>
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
                    <label className="block text-sm font-medium text-gray-700 mb-1">Currency</label>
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
                   <label className="block text-sm font-medium text-gray-700 mb-1">Description</label>
                   <input 
                     type="text" 
                     required
                     value={description}
                     onChange={e => setDescription(e.target.value)}
                     className="w-full border border-gray-300 rounded-xl px-4 py-3 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none text-lg"
                     placeholder="What was it for?"
                   />
                </div>

                {/* First Class Payer Selection */}
                <div>
                  <label className="block text-sm font-bold text-indigo-900 mb-2 flex items-center gap-2">
                    <User size={16} /> Who Paid?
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
                  <label className="block text-sm font-medium text-gray-700 mb-2">Category</label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {Object.values(Category).map(c => (
                      <button
                         key={c}
                         type="button"
                         onClick={() => setCategory(c)}
                         className={`py-2 px-3 rounded-lg border text-sm font-medium transition-colors flex items-center gap-2 ${
                           category === c 
                             ? 'border-blue-600 bg-blue-50 text-blue-700' 
                             : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                         }`}
                      >
                        <CategoryIcon category={c} size={14} />
                        <span className="truncate">{c}</span>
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
                       <span className="text-blue-900 font-medium flex items-center gap-2"><Repeat size={16} /> Make this a recurring expense</span>
                    </label>
                    
                    {isRecurring && (
                      <div className="pl-8 flex items-center gap-3 animate-in fade-in slide-in-from-top-2">
                         <span className="text-sm text-blue-800">Repeats:</span>
                         <select
                           value={recurringInterval}
                           onChange={(e) => setRecurringInterval(e.target.value as RecurringInterval)}
                           className="border-gray-300 rounded-lg py-2 pl-3 pr-8 text-sm focus:ring-blue-500 bg-white"
                         >
                           <option value="weekly">Weekly</option>
                           <option value="monthly">Monthly</option>
                           <option value="yearly">Yearly</option>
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
                    Cancel
                  </button>
                  <button 
                    type="submit" 
                    className="flex-1 py-3 px-4 rounded-xl font-medium text-white bg-blue-600 hover:bg-blue-700 shadow-md shadow-blue-200 transition-colors"
                  >
                    Save Expense
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function CategoryIcon({ category, size = 20 }: { category: Category, size?: number }) {
  switch (category) {
    case Category.FOOD: return <Receipt size={size} />;
    case Category.TRANSPORT: return <Home size={size} />; // Car icon might be better, mapping abstractly
    case Category.HOUSING: return <Home size={size} />;
    case Category.ENTERTAINMENT: return <Tag size={size} />;
    default: return <BarChart2 size={size} />;
  }
}
