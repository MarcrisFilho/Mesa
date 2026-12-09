// Every roll the campaign master makes is secret: it is stored with visibility
// "master", and the database (RLS in dice_rolls_read) shows those rows only to
// the master. Players always roll for the whole campaign.
export function useDiceVisibility(client, campaignId, master) {
  return [campaignId ? (master ? 'master' : 'campaign') : 'personal']
}
