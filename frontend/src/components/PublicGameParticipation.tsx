type Props = {
  participantAccountIds: string[]
  myAccountId?: string | null
  maxPlayers: number
  connected: boolean
  onChange: (participate: boolean) => Promise<void | undefined>
}

export function PublicGameParticipation({
  participantAccountIds, myAccountId, maxPlayers, connected, onChange,
}: Props) {
  const participating = Boolean(myAccountId && participantAccountIds.includes(myAccountId))
  const full = participantAccountIds.length >= maxPlayers
  return (
    <div className="public-game-participation">
      <p>{participantAccountIds.length}/{maxPlayers} oyuncu seçildi. Diğerleri sesli sohbette izleyici olarak kalır.</p>
      {myAccountId && (
        <button
          type="button"
          className={participating ? 'secondary-button' : 'primary-button'}
          disabled={!connected || (!participating && full)}
          onClick={() => void onChange(!participating)}
        >
          {participating ? 'Oyuncu seçiminden ayrıl' : full ? 'İzleyici olarak kal' : 'Oyuna katıl'}
        </button>
      )}
    </div>
  )
}
