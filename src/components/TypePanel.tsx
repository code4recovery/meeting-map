import { Ban, Check } from 'lucide-react';
import type { Program } from '../api';
import { TYPE_GROUPS, typeGroup } from '../lib/meetings';
import { Segmented } from './Segmented';

interface Props {
  program: Program;
  onProgram(program: Program): void;
  typeNames: Map<string, string>;
  /** How many meetings would remain if each type were added to the current filters. */
  counts: Map<string, number>;
  included: string[];
  excluded: string[];
  resultCount: number;
  onChange(included: string[], excluded: string[]): void;
  onClose(): void;
}

export function TypePanel({ program, onProgram, typeNames, counts, included, excluded, resultCount, onChange, onClose }: Props) {
  const without = (list: string[], code: string) => list.filter((t) => t !== code);
  // Types nobody offers here are noise, but a chosen one must stay visible so it can be removed.
  const shown = [...typeNames].filter(([code]) => counts.get(code) || included.includes(code) || excluded.includes(code));
  return (
    <section className="overlay" aria-label="Meeting types">
      <header className="overlay-bar">
        <h1>Meeting types</h1>
        {included.length + excluded.length > 0 && <button className="text-button" onClick={() => onChange([], [])}>Clear</button>}
      </header>
      <div className="overlay-scroll">
        <Segmented
          label="Program"
          value={program}
          onChange={onProgram}
          options={[['AA', 'Alcoholics Anonymous'], ['MA', 'Marijuana Anonymous']]}
        />
        <p className="muted small">
          Check the types a meeting must have, or use <Ban size={13} className="inline-icon" aria-label="Exclude" /> to leave
          a type out. Your choices are remembered.
        </p>
        {shown.length === 0 && <p className="muted">No meeting types in this area yet. Try moving the map.</p>}
        {TYPE_GROUPS.map((group) => {
          const types = shown.filter(([code]) => typeGroup(code) === group).sort((a, b) => a[1].localeCompare(b[1]));
          return types.length > 0 && (
            <fieldset key={group}>
              <legend>{group}</legend>
              {types.map(([code, name]) => {
                const on = included.includes(code);
                const off = excluded.includes(code);
                return (
                  <div key={code} className={`type-option${off ? ' excluded' : ''}`}>
                    <label>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() =>
                          onChange(on ? without(included, code) : [...included, code], without(excluded, code))
                        }
                      />
                      <span className="box"><Check size={13} strokeWidth={3} aria-hidden /></span>
                      <span className="type-name">{name}</span>
                      <span className="count">{off ? 'Excluded' : (counts.get(code) ?? 0).toLocaleString()}</span>
                    </label>
                    <button
                      className="icon-button"
                      aria-pressed={off}
                      aria-label={`Exclude ${name}`}
                      title={off ? `Stop excluding ${name}` : `Exclude ${name}`}
                      onClick={() =>
                        onChange(without(included, code), off ? without(excluded, code) : [...excluded, code])
                      }
                    >
                      <Ban size={16} aria-hidden />
                    </button>
                  </div>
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
