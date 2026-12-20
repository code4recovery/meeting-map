import { useVirtualizer } from '@tanstack/react-virtual';
import { Heart, Video } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Meeting } from '../api';
import { dayNames, formatNumber, msg } from '../lib/i18n';
import { cleanText, distanceMiles, formatDistance, formatTime, isOnlineOnly, listedTypes, meetingStatus, nextMeeting, type Section, type Status } from '../lib/meetings';

interface Props {
  sections: Section[];
  /** On phones the search and filters above scroll away with the list, to leave room for meetings. */
  scrollsWithPage: boolean;
  typeNames: Map<string, string>;
  selectedId: number | null;
  isFavorite(id: number): boolean;
  onToggleFavorite(meeting: Meeting): void;
  onSelect(meeting: Meeting): void;
  onHover(meeting: Meeting | null): void;
  from: [number, number] | null;
  now: Date;
  /** Changing this scrolls the list to the next meeting. */
  resetKey: string;
}

type Item = { kind: 'header'; title: string; count: number } | { kind: 'meeting'; meeting: Meeting };

function sectionTitle({ kind, day }: Section): string {
  switch (kind) {
    case 'today': return msg.today;
    case 'tomorrow': return msg.tomorrow;
    case 'past': return msg.earlierToday;
    case 'unscheduled': return msg.byAppointment;
    case 'later': return dayNames[day!];
  }
}

export function MeetingList({ sections, scrollsWithPage, resetKey, ...row }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const scroller = () => (scrollsWithPage ? list.current?.parentElement : list.current) ?? null;
  // How much there is above the list in whatever scrolls. It changes with suggestions and filter chips.
  const [above, setAbove] = useState(0);
  useLayoutEffect(() => setAbove(scrollsWithPage ? list.current!.offsetTop : 0));
  const items = useMemo(
    () =>
      sections.flatMap((s): Item[] => [
        { kind: 'header', title: sectionTitle(s), count: s.meetings.length },
        ...s.meetings.map((meeting): Item => ({ kind: 'meeting', meeting })),
      ]),
    [sections],
  );
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: scroller,
    scrollMargin: above,
    estimateSize: (i) => (items[i].kind === 'header' ? 38 : 84),
    getItemKey: (i) => {
      const item = items[i];
      return item.kind === 'header' ? item.title : item.meeting.id;
    },
    overscan: 8,
  });

  useEffect(() => {
    const next = nextMeeting(sections, row.now);
    const index = items.findIndex((item) => item.kind === 'meeting' && item.meeting === next);
    // Index 1 is the first meeting: show the heading above it too.
    if (index > 1) virtualizer.scrollToIndex(index, { align: 'start' });
    else scroller()?.scrollTo({ top: 0 });
    // Only when the list itself changes: not every minute, and not while someone is reading.
  }, [resetKey]);

  return (
    <div className="list" ref={list}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map(({ index, key, start }) => {
          const item = items[index];
          return (
            <div
              key={key}
              ref={virtualizer.measureElement}
              data-index={index}
              // Between meetings only: section headings already separate the groups.
              className={`list-item${item.kind === 'meeting' && items[index + 1]?.kind === 'meeting' ? ' divided' : ''}`}
              style={{ transform: `translateY(${start - above}px)` }}
            >
              {item.kind === 'header' ? (
                <h2 className="section-title">
                  {item.title} <span>{formatNumber(item.count)}</span>
                </h2>
              ) : (
                <Row meeting={item.meeting} {...row} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Row({
  meeting: m, typeNames, selectedId, isFavorite, onToggleFavorite, onSelect, onHover, from, now,
}: Omit<Props, 'sections' | 'scrollsWithPage' | 'resetKey'> & { meeting: Meeting }) {
  const miles = from && distanceMiles(m, from);
  const types = listedTypes(m).flatMap((t) => typeNames.get(t) ?? []);
  const where = isOnlineOnly(m) ? msg.online : shortPlace(cleanText(m.location), m.formatted_address ?? '');
  return (
    <div
      className={`row${m.id === selectedId ? ' selected' : ''}`}
      onMouseEnter={() => onHover(m)}
      onMouseLeave={() => onHover(null)}
    >
      <button className="row-main" onClick={() => onSelect(m)}>
        <span className="row-time">
          {formatTime(m.time)}
          <StatusLabel status={meetingStatus(m, now)} />
        </span>
        <span className="row-body">
          <span className="row-name">{cleanText(m.name)}</span>
          <span className="row-meta">
            {miles != null && <b>{formatDistance(miles)} · </b>}
            {where}
          </span>
          <span className="row-meta row-types">
            {m.attendance_option === 'hybrid' && !isOnlineOnly(m) && (
              <span className="hybrid"><Video size={12} aria-hidden /> {msg.alsoOnline}{types.length > 0 && ' · '}</span>
            )}
            {types.join(', ')}
          </span>
        </span>
      </button>
      <FavoriteButton active={isFavorite(m.id)} name={cleanText(m.name)} onClick={() => onToggleFavorite(m)} />
    </div>
  );
}

/** Location name and street address, without repeating an address used as the name. */
function shortPlace(location: string, fullAddress: string): string {
  const address = fullAddress.split(', ').slice(0, 2).join(', ');
  const street = address.split(', ')[0].toLowerCase();
  return !location || (street && location.toLowerCase().startsWith(street)) ? address : [location, address].filter(Boolean).join(', ');
}

export function StatusLabel({ status }: { status: Status }) {
  if (!status || status.kind === 'past') return null;
  return (
    <span className={`status ${status.kind}`}>
      {status.kind === 'now' ? msg.inProgress : msg.inMinutes(status.minutes)}
    </span>
  );
}

export function FavoriteButton({ active, name, onClick }: { active: boolean; name: string; onClick(): void }) {
  return (
    <button
      className={`icon-button favorite${active ? ' on' : ''}`}
      aria-pressed={active}
      aria-label={msg.save(name)}
      title={active ? msg.unsaveMeeting : msg.saveMeeting}
      onClick={onClick}
    >
      <Heart size={18} fill={active ? 'currentColor' : 'none'} aria-hidden />
    </button>
  );
}
