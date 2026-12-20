import 'leaflet/dist/leaflet.css'
import { CircleMarker, MapContainer, TileLayer, Tooltip } from 'react-leaflet'
import { useTranslation } from 'react-i18next'
import type { IssuePin } from '../api/publicApi'
import { DEFAULT_CENTER } from '../forms/defaultCenter'
import { useLocalized } from '../i18n/useLocalized'

/**
 * The pins of the public issue map. Open issues are filled amber dots, solved ones hollow green rings, so the
 * state does not rest on colour alone. Colours come from CSS classes (`issue-pin-*`), which follow the theme.
 */
export function IssueMap({ pins, label }: { pins: IssuePin[]; label: string }) {
  const { t } = useTranslation()
  const { date } = useLocalized()

  return (
    <div className="h-[28rem] overflow-hidden rounded-lg border border-slate-300" role="region" aria-label={label}>
      <MapContainer center={DEFAULT_CENTER} zoom={13} className="h-full w-full">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {pins.map((pin, index) => (
          <CircleMarker
            // Two reports can share a rounded point: the index keeps the keys unique.
            key={`${pin.lat},${pin.lng},${index}`}
            center={{ lat: pin.lat, lng: pin.lng }}
            radius={pin.resolved ? 7 : 8}
            // A creation option: pathOptions go through setStyle, which ignores className.
            className={pin.resolved ? 'issue-pin-resolved' : 'issue-pin-open'}
          >
            <Tooltip>
              <strong>{t(`issueMap.category.${pin.category}`, { defaultValue: t('issueMap.category.OTHER') })}</strong>
              <br />
              {t(pin.resolved ? 'issueMap.resolved' : 'issueMap.open')}
              <br />
              {date(pin.reportedOn)}
              {pin.reports > 1 && (
                <>
                  <br />
                  {t('issueMap.reports', { count: pin.reports })}
                </>
              )}
            </Tooltip>
          </CircleMarker>
        ))}
      </MapContainer>
    </div>
  )
}
