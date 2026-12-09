import 'leaflet/dist/leaflet.css'
import { CircleMarker, MapContainer, TileLayer, useMapEvents } from 'react-leaflet'
import { useTranslation } from 'react-i18next'
import type { GeoPoint } from '../api/types'

/** Suceava city centre: the demo city hall. */
const DEFAULT_CENTER: GeoPoint = { lat: 47.6514, lng: 26.2556 }

interface Props {
  id: string
  value: GeoPoint | null
  onChange: (value: GeoPoint | null) => void
  describedBy?: string | undefined
  invalid: boolean
}

function ClickToPick({ onPick }: { onPick: (point: GeoPoint) => void }) {
  useMapEvents({
    click: (event) => onPick({ lat: round(event.latlng.lat), lng: round(event.latlng.lng) }),
  })
  return null
}

function round(value: number): number {
  return Math.round(value * 1e6) / 1e6
}

/**
 * Map + coordinate inputs. A map alone is not accessible to keyboard and screen-reader users,
 * so the latitude/longitude inputs are the primary control and the map is a convenience.
 */
export function LocationPicker({ id, value, onChange, describedBy, invalid }: Props) {
  const { t } = useTranslation()

  const setCoordinate = (key: keyof GeoPoint, raw: string) => {
    const number = raw === '' ? Number.NaN : Number(raw)
    const next = { ...(value ?? DEFAULT_CENTER), [key]: number }
    onChange(Number.isNaN(next.lat) || Number.isNaN(next.lng) ? null : next)
  }

  const useMyLocation = () => {
    navigator.geolocation?.getCurrentPosition((position) =>
      onChange({ lat: round(position.coords.latitude), lng: round(position.coords.longitude) }),
    )
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor={`${id}-lat`} className="block text-sm font-medium">
            {t('form.latitude')}
          </label>
          <input
            id={`${id}-lat`}
            type="number"
            step="any"
            className="input w-40"
            value={value?.lat ?? ''}
            onChange={(e) => setCoordinate('lat', e.target.value)}
            aria-invalid={invalid}
            aria-describedby={describedBy}
          />
        </div>
        <div>
          <label htmlFor={`${id}-lng`} className="block text-sm font-medium">
            {t('form.longitude')}
          </label>
          <input
            id={`${id}-lng`}
            type="number"
            step="any"
            className="input w-40"
            value={value?.lng ?? ''}
            onChange={(e) => setCoordinate('lng', e.target.value)}
            aria-invalid={invalid}
            aria-describedby={describedBy}
          />
        </div>
        <button type="button" className="btn-secondary" onClick={useMyLocation}>
          {t('form.useMyLocation')}
        </button>
      </div>

      <div className="h-72 overflow-hidden rounded border border-slate-300" aria-hidden="true">
        <MapContainer center={value ?? DEFAULT_CENTER} zoom={14} className="h-full w-full" keyboard={false}>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ClickToPick onPick={onChange} />
          {value && <CircleMarker center={value} radius={10} pathOptions={{ color: '#b91c1c' }} />}
        </MapContainer>
      </div>
      <p className="text-sm text-slate-600">{t('form.mapHint')}</p>
    </div>
  )
}
