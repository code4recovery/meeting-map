import { Ban, Check } from 'lucide-react';
import type { Program } from '../api';
import { formatNumber, locale, msg } from '../lib/i18n';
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
    <section className="overlay" aria-label={msg.meetingTypes}>
      <header className="overlay-bar">
        <h1>{msg.meetingTypes}</h1>
        {included.length + excluded.length > 0 && <button className="text-button" onClick={() => onChange([], [])}>{msg.clear}</button>}
      </header>
      <div className="overlay-scroll">
        <Segmented
          label={msg.program}
          value={program}
          onChange={onProgram}
          options={[['AA', msg.programs.AA], ['MA', msg.programs.MA]]}
        />
        <p className="muted small">
          {msg.typesHelp[0]} <Ban size={13} className="inline-icon" aria-label={msg.exclude} /> {msg.typesHelp[1]}
        </p>
        {shown.length === 0 && <p className="muted">{msg.noTypes}</p>}
        {TYPE_GROUPS.map((group) => {
          const types = shown.filter(([code]) => typeGroup(code) === group).sort((a, b) => a[1].localeCompare(b[1], locale));
          return types.length > 0 && (
            <fieldset key={group}>
              <legend>{msg.groups[group]}</legend>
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
                      <span className="count">{off ? msg.excluded : formatNumber(counts.get(code) ?? 0)}</span>
                    </label>
                    <button
                      className="icon-button"
                      aria-pressed={off}
                      aria-label={msg.excludeType(name)}
                      title={off ? msg.stopExcluding(name) : msg.excludeType(name)}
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
          {msg.showMeetings(resultCount)}
        </button>
      </footer>
    </section>
  );
}
