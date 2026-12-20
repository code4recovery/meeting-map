import { CalendarPlus, ChevronDown, ChevronLeft, ChevronRight, ExternalLink, MapPin, Navigation, Phone, Share, Video } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Meeting } from '../api';
import { googleCalendarUrl, toEvent, toIcs } from '../lib/calendar';
import { dayNames, locale, msg, shortDayNames } from '../lib/i18n';
import { siteUrl } from '../lib/links';
import { cleanText, directionsUrl, formatTime, hasPin, isOnlineOnly, listedTypes, meetingStatus, safeUrl } from '../lib/meetings';
import { FavoriteButton, StatusLabel } from './MeetingList';

interface Props {
  meeting: Meeting;
  /** Everything else held at the same place, all week. */
  others: Meeting[];
  typeNames: Map<string, string>;
  favorite: boolean;
  now: Date;
  onBack(): void;
  onSelect(meeting: Meeting): void;
  onToggleFavorite(): void;
  onShowOnMap(): void;
}

export function MeetingDetail({
  meeting: m, others, typeNames, favorite, now, onBack, onSelect, onToggleFavorite, onShowOnMap,
}: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [m.id]);

  const types = (m.types ?? []).flatMap((t) => typeNames.get(t) ?? []).sort((a, b) => a.localeCompare(b, locale));
  const joinUrl = safeUrl(m.conference_url);
  const website = safeUrl(m.website);
  const phone = m.conference_phone?.replace(/[^\d+,#*]/g, '');
  const name = cleanText(m.name);
  const group = cleanText(m.group);
  const inPerson = !isOnlineOnly(m);

  return (
    <article className="overlay" aria-label={name}>
      <header className="overlay-bar">
        <button className="button back" onClick={onBack}><ChevronLeft size={18} aria-hidden /> {msg.back}</button>
        <div className="overlay-tools">
          <ShareButton meeting={m} />
          <FavoriteButton active={favorite} name={name} onClick={onToggleFavorite} />
        </div>
      </header>
      <div className="overlay-scroll">
        <h1 ref={heading} tabIndex={-1}>{name}</h1>
        <p className="when">
          {m.day == null ? msg.byAppointment : `${dayNames[m.day]}, `}
          {m.day != null && (m.time && m.end_time ? msg.timeRange(formatTime(m.time), formatTime(m.end_time)) : formatTime(m.time))}
          <StatusLabel status={meetingStatus(m, now)} />
        </p>

        <div className="actions">
          {inPerson && (
            <a className="button primary" href={directionsUrl(m)} target="_blank" rel="noreferrer">
              <Navigation size={16} aria-hidden /> {msg.directions}
            </a>
          )}
          {(joinUrl || phone) && (
            <div className="side-by-side">
              {joinUrl && (
                <a className={`button${inPerson ? '' : ' primary'}`} href={joinUrl} target="_blank" rel="noreferrer">
                  <Video size={16} aria-hidden /> {msg.joinOnline}
                </a>
              )}
              {phone && (
                <a className="button" href={`tel:${encodeURIComponent(phone)}`}><Phone size={16} aria-hidden /> {msg.callIn}</a>
              )}
            </div>
          )}
          <AddToCalendar key={m.id} meeting={m} />
        </div>

        {types.length > 0 && <ul className="tags">{types.map((t) => <li key={t}>{t}</li>)}</ul>}

        {inPerson && (
          <section>
            <h2>{msg.location}</h2>
            {m.location && <p><strong>{cleanText(m.location)}</strong></p>}
            <p>{m.formatted_address}</p>
            {m.approximate === 'yes' && <p className="muted">{msg.approximate}</p>}
            <Text>{m.location_notes}</Text>
            {hasPin(m) && (
              <button className="text-button" onClick={onShowOnMap}><MapPin size={15} aria-hidden /> {msg.jumpToLocation}</button>
            )}
          </section>
        )}
        {(m.conference_url_notes || m.conference_phone_notes) && (
          <section>
            <h2>{msg.joiningOnline}</h2>
            <Text>{m.conference_url_notes}</Text>
            <Text>{m.conference_phone_notes}</Text>
          </section>
        )}
        {m.notes && <section><h2>{msg.notes}</h2><Text>{m.notes}</Text></section>}
        {((group && group !== name) || m.district || website) && (
          <section>
            <h2>{msg.group}</h2>
            {group && group !== name && <p>{group}</p>}
            {m.district && <p className="muted">{cleanText(m.district)}</p>}
            {website && (
              <a className="text-button" href={website} target="_blank" rel="noreferrer">
                <ExternalLink size={15} aria-hidden /> {msg.website}
              </a>
            )}
          </section>
        )}
        {others.length > 0 && <Others meetings={others} typeNames={typeNames} onSelect={onSelect} />}
        {m.updated && (
          <p className="muted small">{msg.updated(new Date(m.updated).toLocaleDateString(locale, { dateStyle: 'medium' }))}</p>
        )}
      </div>
    </article>
  );
}

function Others({ meetings, typeNames, onSelect }: Pick<Props, 'typeNames' | 'onSelect'> & { meetings: Meeting[] }) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <section>
      <button className="button full" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Chevron size={18} aria-hidden /> {msg.othersHere(meetings.length)}
      </button>
      {open && (
        <ul className="others">
          {meetings.map((other) => (
            <li key={other.id}>
              <button onClick={() => onSelect(other)}>
                <span className="row-time">
                  {other.day == null ? msg.byAppointmentShort : shortDayNames[other.day]}
                  <br />
                  {other.time && formatTime(other.time)}
                </span>
                <span>
                  <span className="row-name">{cleanText(other.name)}</span>
                  <span className="row-meta">{listedTypes(other).flatMap((t) => typeNames.get(t) ?? []).join(', ')}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Only where the device has a share sheet: phones, and Safari on a Mac. */
function ShareButton({ meeting: m }: { meeting: Meeting }) {
  if (!('share' in navigator)) return null;
  const when = m.day == null ? [] : [dayNames[m.day], m.time && formatTime(m.time)];
  const text = [cleanText(m.name), ...when].filter(Boolean).join(', ');
  return (
    <button
      className="icon-button"
      aria-label={msg.share}
      title={msg.share}
      // Closing the sheet without sharing counts as an error.
      onClick={() => void navigator.share({ title: cleanText(m.name), text, url: siteUrl(m) }).catch(() => {})}
    >
      <Share size={18} aria-hidden />
    </button>
  );
}

function AddToCalendar({ meeting }: { meeting: Meeting }) {
  const [open, setOpen] = useState(false);
  const event = toEvent(meeting, new Date());
  if (!event) return null;

  function download() {
    const url = URL.createObjectURL(new Blob([toIcs(event!, meeting.id, new Date())], { type: 'text/calendar' }));
    Object.assign(document.createElement('a'), { href: url, download: `${meeting.slug || 'meeting'}.ics` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    setOpen(false);
  }

  return (
    <>
      <button className="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <CalendarPlus size={16} aria-hidden /> {msg.addToCalendar}
      </button>
      {open && (
        <div className="calendar-options">
          <a href={googleCalendarUrl(event)} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}>Google Calendar</a>
          <button onClick={download}>{msg.otherCalendars}</button>
        </div>
      )}
    </>
  );
}

function Text({ children }: { children?: string }) {
  const text = cleanText(children);
  return text ? <p className="prose">{text}</p> : null;
}
