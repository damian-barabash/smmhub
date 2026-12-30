import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useApp } from '../lib/app.jsx'
import { emailOf, sb } from '../lib/supabase.js'
import { Logo } from '../components/Logo.jsx'
import { Btn, Field } from '../components/ui.jsx'
import { Icon } from '../components/Icon.jsx'

export default function Login() {
  const { problem } = useApp()
  const [u, setU] = useState(''), [p, setP] = useState(''), [show, setShow] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const go = async (e) => {
    e.preventDefault(); setBusy(true); setErr('')
    const { error } = await sb.auth.signInWithPassword({ email: emailOf(u), password: p })
    if (error) { setErr(/invalid|validate/i.test(error.message) ? 'Nieprawidłowy login lub hasło.' : /rate|many/i.test(error.message) ? 'Zbyt wiele prób. Odczekaj chwilę.' : 'Brak połączenia z serwerem.'); setBusy(false) }
  }
  const msg = err || problem
  return <div className="login">
    <motion.div className="login-logo" layoutId="brand" transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}><Logo intro /></motion.div>
    <motion.form onSubmit={go} className="login-form" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.25, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}>
      <h1>Zaloguj się</h1>
      <Field label="Login"><input value={u} onChange={(e) => setU(e.target.value)} autoComplete="username" autoCapitalize="none" spellCheck="false" required /></Field>
      <Field label="Hasło"><span className="with-btn"><input type={show ? 'text' : 'password'} value={p} onChange={(e) => setP(e.target.value)} autoComplete="current-password" required />
        <Btn icon={show ? 'eyeOff' : 'eye'} aria-label={show ? 'Ukryj hasło' : 'Pokaż hasło'} onClick={() => setShow(!show)} /></span></Field>
      <AnimatePresence>{msg && <motion.p role="alert" className="form-err" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1, x: [0, -7, 6, -4, 0] }} exit={{ height: 0, opacity: 0 }}><Icon name="danger" size={18} />{msg}</motion.p>}</AnimatePresence>
      <Btn kind="main" type="submit" busy={busy} className="big">Wejdź</Btn>
    </motion.form></div>
}
