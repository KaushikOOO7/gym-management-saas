import { randomUUID } from "node:crypto";

// Map<gymId, Set<{ id: string, res: import("express").Response }>>
const gymSubscribers = new Map();

export function subscribeToGymEvents(gymId, res) {
    const clientId = randomUUID();
    if (!gymSubscribers.has(gymId)) {
        gymSubscribers.set(gymId, new Set());
    }
    const entry = { id: clientId, res };
    gymSubscribers.get(gymId).add(entry);

    res.write(`id: ${clientId}\nevent: connected\ndata: ${JSON.stringify({ connected: true, gymId })}\n\n`);

    const heartbeat = setInterval(() => {
        try {
            res.write(`: heartbeat ${Date.now()}\n\n`);
        } catch {
            clearInterval(heartbeat);
        }
    }, 25000);

    return () => {
        clearInterval(heartbeat);
        const set = gymSubscribers.get(gymId);
        if (set) {
            set.delete(entry);
            if (set.size === 0) {
                gymSubscribers.delete(gymId);
            }
        }
    };
}

export function emitGymEvent(gymId, eventType, payload = {}) {
    const set = gymSubscribers.get(gymId);
    if (!set || set.size === 0) return;

    const eventId = randomUUID();
    const data = JSON.stringify({
        id: eventId,
        type: eventType,
        timestamp: new Date().toISOString(),
        ...payload
    });

    for (const client of set) {
        try {
            client.res.write(`id: ${eventId}\nevent: ${eventType}\ndata: ${data}\n\n`);
        } catch {
            set.delete(client);
        }
    }
}
