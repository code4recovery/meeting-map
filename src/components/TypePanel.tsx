import { Check } from 'lucide-react';
import type { Program } from '../api';
import { TYPE_GROUPS, typeGroup } from '../lib/meetings';
import { Segmented } from './Segmented';

interface Props {
  program: Program;
  onProgram(program: Program): void;
  typeNames: Map<string, string>;
  /** How many meetings would remain if each type were added to the current filters. */
  counts: Map<string, number>;
  selected: string[];
  resultCount: number;
  onChange(types: string[]): void;
  onClose(): void;
}

export function TypePanel({ program, onProgram, typeNames, counts, selected, resultCount, onChange, onClose }: Props) {
  // Types nobody offers here are noise, but a selected one must stay visible so it can be removed.
  const shown = [...typeNames].filter(([code]) => counts.get(code) || selected.includes(code));
  return (
    <section className="overlay" aria-label="Meeting types">
      <header className="overlay-bar">
        <h1>Meeting types</h1>
        {selected.length > 0 && <button className="text-button" onClick={() => onChange([])}>Clear</button>}
      </header>
      <div className="overlay-scroll">
        <Segmented
          label="Program"
          value={program}
          onChange={onProgram}
          options={[['AA', 'Alcoholics Anonymous'], ['MA', 'Marijuana Anonymous']]}
        />
        <p className="muted small">Meetings must match every type you choose. Your choices are remembered.</p>
        {shown.length === 0 && <p className="muted">No meeting types in this area yet. Try moving the map.</p>}
        {TYPE_GROUPS.map((group) => {
          const types = shown.filter(([code]) => typeGroup(code) === group).sort((a, b) => a[1].localeCompare(b[1]));
          return types.length > 0 && (
            <fieldset key={group}>
              <legend>{group}</legend>
              {types.map(([code, name]) => {
                const on = selected.includes(code);
                return (
                  <label key={code} className="type-option">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => onChange(on ? selected.filter((t) => t !== code) : [...selected, code])}
                    />
                    <span className="box"><Check size={13} strokeWidth={3} aria-hidden /></span>
                    <span>{name}</span>
                    <span className="count">{(counts.get(code) ?? 0).toLocaleString()}</span>
                  </label>
                );
              })}
            </fieldset>
          );
        })}
      </div>
      <footer className="overlay-foot">
        <button className="button primary" onClick={onClose}>
          Show {resultCount.toLocaleString()} {resultCount === 1 ? 'meeting' : 'meetings'}
        </button>
      </footer>
    </section>
  );
}
