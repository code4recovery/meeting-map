import { ChevronLeft, ExternalLink, MapPin, Navigation, Phone, Video } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { Meeting } from '../api';
import { cleanText, DAYS, directionsUrl, formatTime, hasPin, isOnlineOnly, listedTypes, meetingStatus, safeUrl } from '../lib/meetings';
import { FavoriteButton, StatusLabel } from './MeetingList';

/** Feeds refresh daily, so a longer gap means the meeting may have been delisted. */
const STALE_DAYS = 14;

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

  const types = (m.types ?? []).flatMap((t) => typeNames.get(t) ?? []);
  const joinUrl = safeUrl(m.conference_url);
  const website = safeUrl(m.website);
  const phone = m.conference_phone?.replace(/[^\d+,#*]/g, '');
  const name = cleanText(m.name);
  const group = cleanText(m.group);
  const inPerson = !isOnlineOnly(m);
  const stale = m.data_freshness_days != null && m.data_freshness_days > STALE_DAYS;

  return (
    <article className="overlay" aria-label={name}>
      <header className="overlay-bar">
        <button className="button back" onClick={onBack}><ChevronLeft size={18} aria-hidden /> Back</button>
        <FavoriteButton active={favorite} name={name} onClick={onToggleFavorite} />
      </header>
      <div className="overlay-scroll">
        <h1 ref={heading} tabIndex={-1}>{name}</h1>
        <p className="when">
          {m.day == null ? 'By appointment' : `${DAYS[m.day]}, ${formatTime(m.time)}`}
          {m.time && m.end_time && ` to ${formatTime(m.end_time)}`}
          <StatusLabel status={meetingStatus(m, now)} />
        </p>

        <div className="actions">
          {inPerson && (
            <a className="button primary" href={directionsUrl(m)} target="_blank" rel="noreferrer">
              <Navigation size={16} aria-hidden /> Directions
            </a>
          )}
          {joinUrl && (
            <a className={`button${inPerson ? '' : ' primary'}`} href={joinUrl} target="_blank" rel="noreferrer">
              <Video size={16} aria-hidden /> Join online
            </a>
          )}
          {phone && (
            <a className="button" href={`tel:${encodeURIComponent(phone)}`}><Phone size={16} aria-hidden /> Call in</a>
          )}
        </div>

        {stale && (
          <p className="notice">
            This meeting hasn’t appeared in its source listing for {m.data_freshness_days} days. Check that it’s still
            running before you go.
          </p>
        )}

        {types.length > 0 && <ul className="tags">{types.map((t) => <li key={t}>{t}</li>)}</ul>}

        {inPerson && (
          <section>
            <h2>Location</h2>
            {m.location && <p><strong>{cleanText(m.location)}</strong></p>}
            <p>{m.formatted_address}</p>
            {m.approximate === 'yes' && <p className="muted">Only an approximate location is listed.</p>}
            <Text>{m.location_notes}</Text>
            {hasPin(m) && (
              <button className="text-button" onClick={onShowOnMap}><MapPin size={15} aria-hidden /> Jump to location</button>
            )}
          </section>
        )}
        {(m.conference_url_notes || m.conference_phone_notes) && (
          <section>
            <h2>Joining online</h2>
            <Text>{m.conference_url_notes}</Text>
            <Text>{m.conference_phone_notes}</Text>
          </section>
        )}
        {m.notes && <section><h2>Notes</h2><Text>{m.notes}</Text></section>}
        {((group && group !== name) || m.district || website) && (
          <section>
            <h2>Group</h2>
            {group && group !== name && <p>{group}</p>}
            {m.district && <p className="muted">{cleanText(m.district)}</p>}
            {website && (
              <a className="text-button" href={website} target="_blank" rel="noreferrer">
                <ExternalLink size={15} aria-hidden /> Website
              </a>
            )}
          </section>
        )}
        {others.length > 0 && (
          <section>
            <h2>{others.length} other {others.length === 1 ? 'meeting' : 'meetings'} at this location</h2>
            <ul className="others">
              {others.map((other) => (
                <li key={other.id}>
                  <button onClick={() => onSelect(other)}>
                    <span className="row-time">
                      {other.day == null ? 'By appt.' : DAYS[other.day].slice(0, 3)}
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
          </section>
        )}
        {m.updated && (
          <p className="muted small">Listing updated {new Date(m.updated).toLocaleDateString(undefined, { dateStyle: 'medium' })}</p>
        )}
      </div>
    </article>
  );
}

function Text({ children }: { children?: string }) {
  const text = cleanText(children);
  return text ? <p className="prose">{text}</p> : null;
}
