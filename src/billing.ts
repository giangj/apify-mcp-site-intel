import { Actor, log } from 'apify';

export type BillingEventName =
    | 'site-audit'
    | 'markdown-extract'
    | 'b2b-signals'
    | 'competitor-compare';

export type ChargeFn = (eventName: BillingEventName, count?: number) => Promise<void>;

/**
 * Zero-charge-on-error helper: only call this AFTER data has been successfully extracted.
 * On local development runs (outside Apify platform), it safely skips charging unless
 * APIFY_CHARGING_ENABLED=1 is explicitly set.
 */
export const chargeEventSafe: ChargeFn = async (eventName, count = 1) => {
    if (count <= 0) return;
    const shouldCharge = Actor.isAtHome() || process.env.APIFY_CHARGING_ENABLED === '1';
    if (!shouldCharge) {
        log.debug(`Skipping PPE charge outside Apify runtime: ${eventName} x${count}`);
        return;
    }

    await Actor.charge({ eventName, count });
    log.info(`Charged PPE event: ${eventName} x${count}`);
};
