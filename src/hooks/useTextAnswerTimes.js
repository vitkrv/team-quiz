import { useEffect, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { textAnswerTimesRef } from '../actions/gameStorage';

export default function useTextAnswerTimes(roomRef, sessionId, hostId) {
    const [times, setTimes] = useState(null);
    useEffect(() => {
        if (!sessionId || !hostId) return undefined;
        return onSnapshot(textAnswerTimesRef(roomRef, sessionId), { includeMetadataChanges: true }, (snapshot) => {
            if (snapshot.metadata.fromCache) return;
            setTimes({ roomRef, sessionId, hostId, elapsedMs: snapshot.data()?.elapsedMs });
        }, () => setTimes(null));
    }, [roomRef, sessionId, hostId]);

    return times && times.roomRef === roomRef && times.sessionId === sessionId && times.hostId === hostId ? times.elapsedMs : undefined;
}
