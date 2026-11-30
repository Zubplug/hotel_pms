'use client';

import { useEffect, useState } from 'react';
import { Calculator, Delete, Equal, X } from 'lucide-react';

function calculateExpression(expression: string): number {
  const normalized = expression.replace(/\s+/g, '');
  const tokens = normalized.match(/\d*\.?\d+|[()+\-*/%]/g);
  if (!tokens || tokens.join('') !== normalized) throw new Error('Enter a valid calculation.');

  const values: number[] = [];
  const operators: string[] = [];
  const precedence: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2 };
  const apply = () => {
    const operator = operators.pop();
    const right = values.pop();
    const left = values.pop();
    if (!operator || left === undefined || right === undefined) throw new Error('Enter a valid calculation.');
    if (operator === '/' && right === 0) throw new Error('Cannot divide by zero.');
    values.push(operator === '+' ? left + right : operator === '-' ? left - right : operator === '*' ? left * right : operator === '/' ? left / right : left % right);
  };

  for (const token of tokens) {
    if (/^\d/.test(token) || token.startsWith('.')) values.push(Number(token));
    else if (token === '(') operators.push(token);
    else if (token === ')') {
      while (operators.at(-1) && operators.at(-1) !== '(') apply();
      if (operators.pop() !== '(') throw new Error('Enter a valid calculation.');
    } else {
      while (true) {
        const topOperator = operators.at(-1);
        if (!topOperator || topOperator === '(' || precedence[topOperator] < precedence[token]) break;
        apply();
      }
      operators.push(token);
    }
  }
  while (operators.length) {
    if (operators.at(-1) === '(') throw new Error('Enter a valid calculation.');
    apply();
  }
  if (values.length !== 1 || !Number.isFinite(values[0])) throw new Error('Enter a valid calculation.');
  return values[0];
}

const keys = ['7', '8', '9', '/', '4', '5', '6', '*', '1', '2', '3', '-', '0', '.', '(', ')', '%', 'C', '⌫', '+'];

export function PosCalculatorModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [expression, setExpression] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setExpression('');
    setResult('');
    setError('');
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Enter') {
        event.preventDefault();
        try { setResult(String(calculateExpression(expression))); setError(''); } catch (caught: any) { setError(caught.message); }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [expression, isOpen, onClose]);

  if (!isOpen) return null;

  const calculate = () => {
    try { setResult(String(calculateExpression(expression))); setError(''); }
    catch (caught: any) { setError(caught.message); setResult(''); }
  };
  const press = (key: string) => {
    setError('');
    if (key === 'C') { setExpression(''); setResult(''); return; }
    if (key === '⌫') { setExpression((value) => value.slice(0, -1)); setResult(''); return; }
    setExpression((value) => `${value}${key}`);
    setResult('');
  };

  return <div className="fixed inset-0 z-[190] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="pos-calculator-title">
    <section className="w-full max-w-[370px] overflow-hidden rounded-[28px] bg-white shadow-2xl ring-1 ring-white/20">
      <header className="flex items-center justify-between bg-slate-950 px-5 py-4 text-white">
        <div className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-500/20 text-indigo-300"><Calculator className="h-5 w-5" /></span><div><p className="text-[10px] font-black uppercase tracking-[.18em] text-indigo-300">Quick tool</p><h2 id="pos-calculator-title" className="text-base font-black">Calculator</h2></div></div>
        <button type="button" onClick={onClose} aria-label="Close calculator" className="rounded-xl p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
      </header>
      <div className="p-4">
        <div className="rounded-2xl bg-slate-100 p-3 ring-1 ring-slate-200"><p className="min-h-5 truncate text-right text-xs font-semibold text-slate-500">{expression || 'Ready for a calculation'}</p><p className="mt-1 truncate text-right text-3xl font-black tracking-tight text-slate-900">{result || '0'}</p></div>
        {error && <p className="mt-2 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">{error}</p>}
        <div className="mt-3 grid grid-cols-4 gap-2">{keys.map((key) => <button key={key} type="button" onClick={() => press(key)} className={`h-11 rounded-xl text-sm font-black transition active:scale-95 ${key === 'C' ? 'bg-rose-50 text-rose-700 hover:bg-rose-100' : key === '⌫' ? 'bg-slate-200 text-slate-700 hover:bg-slate-300' : ['/', '*', '-', '+', '%'].includes(key) ? 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100' : 'bg-slate-50 text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100'}`}>{key === '⌫' ? <Delete className="mx-auto h-4 w-4" /> : key}</button>)}<button type="button" onClick={calculate} className="col-span-4 inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-black text-white shadow-lg shadow-indigo-600/20 transition hover:bg-indigo-700 active:scale-[.99]"><Equal className="h-4 w-4" />Calculate</button></div>
        <p className="mt-3 text-center text-[10px] font-semibold text-slate-400">Reference only. It does not change orders, payments, or accounting.</p>
      </div>
    </section>
  </div>;
}
