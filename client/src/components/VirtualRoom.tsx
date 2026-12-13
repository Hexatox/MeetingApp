import { VideoTile } from './VideoTile';
import type { RemotePeerState } from '../types/meeting';

interface VirtualPerson { id: string; name: string; stream: MediaStream | null; audioEnabled: boolean; videoEnabled: boolean; isLocal?: boolean; connectionState?: RemotePeerState['connectionState']; }

interface VirtualRoomProps { people: VirtualPerson[]; speakingIds: Set<string>; layout: 'boardroom' | 'u-shape'; }

export function VirtualRoom({ people, speakingIds, layout }: VirtualRoomProps) {
  return <div className={`virtual-room virtual-room-${layout}`}>
    <div className="virtual-room-wall"><span className="room-light room-light-left" /><span className="room-light room-light-right" /><div className="room-window"><span>LOOMIS HQ</span></div><div className="room-title">Virtual Conference Room</div></div>
    <div className="conference-table"><div className="table-surface" /><div className="table-base" /></div>
    <div className="virtual-people" data-count={people.length}>
      {people.map((person, index) => <div className={`virtual-person virtual-person-${index + 1}`} key={person.id}><VideoTile name={person.name} stream={person.stream} audioEnabled={person.audioEnabled} videoEnabled={person.videoEnabled} isLocal={person.isLocal} isSpeaking={speakingIds.has(person.id)} connectionState={person.connectionState} /></div>)}
    </div>
    <div className="room-ambient-label"><span className="ambient-dot" /> Live room · {people.length} {people.length === 1 ? 'participant' : 'participants'}</div>
  </div>;
}
