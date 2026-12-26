import { useState, type ReactNode } from 'react';
import { usePersistentState } from '../lib/hooks';
import { msg } from '../lib/i18n';

const YEAR = '1935';

/** Explains the test to first-time visitors. A light check, not security: once answered, this device isn't asked again. */
export function Welcome({ children }: { children: ReactNode }) {
  const [welcomed, setWelcomed] = usePersistentState('mf.welcomed', false);
  const [answer, setAnswer] = useState('');
  const [wrong, setWrong] = useState(false);
  if (welcomed) return children;

  return (
    <main className="welcome">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (answer === YEAR) setWelcomed(true);
          else setWrong(true);
        }}
      >
        <img src="/icon.svg" alt="" width={56} height={56} />
        <h1>{msg.title}</h1>
        {msg.welcome.map((text) => <p key={text}>{text}</p>)}
        <label htmlFor="year">{msg.welcomeQuestion}</label>
        <div className="welcome-answer">
          <input
            id="year"
            value={answer}
            onChange={(e) => { setAnswer(e.target.value.replace(/\D/g, '').slice(0, YEAR.length)); setWrong(false); }}
            // Phones show the number pad. Not type="number", which adds arrows and allows signs and decimals.
            inputMode="numeric"
            pattern="[0-9]*"
            enterKeyHint="go"
            autoComplete="off"
            required
            aria-invalid={wrong}
            aria-describedby={wrong ? 'year-wrong' : undefined}
          />
          <button className="button primary">{msg.welcomeContinue}</button>
        </div>
        {wrong && <p id="year-wrong" className="notice" role="alert">{msg.welcomeWrong}</p>}
      </form>
    </main>
  );
}
