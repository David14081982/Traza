import { useMemo, type CSSProperties } from 'react'
import type { Project } from './engine'
import { assessRegulations, CURRENT_REFORM_URL, MUNICIPAL_REGULATION_URL, NTC_ARCHITECTURE_URL, REGULATIONS_CHECKED_AT, regulatoryGeometrySignature, type RegulationResult } from './regulations'
import { parseRegulatoryEvidence, type ParkingRegulatoryEvidence, type RegulatoryEvidence, type RoomRegulatoryEvidence } from './regulatoryEvidence'

const box: CSSProperties = { padding: 14, border: '1px solid var(--line)', borderRadius: 12, display: 'grid', gap: 12, minWidth: 0 }
const row: CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))', gap: 12 }
const numeric = (value: string) => value === '' ? undefined : Number(value)
const labels = { pass: 'Criterio parcial comprobado', fail: 'Criterio no satisfecho', unknown: 'No evaluado' }
const colors = { pass: '#236447', fail: '#a51e51', unknown: '#696059' }

function Result({ result }: { result: RegulationResult }) {
  return <article style={{ ...box, gap: 6 }} data-regulation={result.id}>
    <strong style={{ fontSize: 13 }}>{result.title}</strong>
    <span style={{ color: colors[result.status], fontSize: 12, fontWeight: 800 }}>{result.category === 'geometry' && result.status === 'pass' ? 'Sin errores geométricos detectados' : labels[result.status]}</span>
    <p style={{ fontSize: 12 }}>{result.detail}</p>
    {result.correction && <p style={{ fontSize: 12 }}><strong>Corrección a revisar: </strong>{result.correction}</p>}
    {result.missingData.length > 0 && <details><summary style={{ cursor: 'pointer', minHeight: 36, paddingTop: 8, fontSize: 12 }}>Datos pendientes ({result.missingData.length})</summary><ul style={{ margin: '4px 0', paddingLeft: 18, fontSize: 12, color: 'var(--muted)' }}>{result.missingData.map(item => <li key={item} style={{ marginBottom: 6 }}>{item}</li>)}</ul></details>}
    {result.sources.map(source => <a key={`${source.url}-${source.article}`} href={`${source.url}#page=${source.pdfPage}`} target="_blank" rel="noopener noreferrer" style={{ fontSize: 11, overflowWrap: 'anywhere', lineHeight: 1.6 }} title={`${source.title}. Consulta: ${source.checkedAt}`}>{source.article} · PDF p. {source.pdfPage}</a>)}
  </article>
}

export default function RegulationsPanel({ project, onChange }: { project: Project; onChange?: (project: Project) => void }) {
  const evidence = parseRegulatoryEvidence(project.regulatoryEvidence) ?? { schemaVersion: 1 } as RegulatoryEvidence
  const results = useMemo(() => assessRegulations(project), [project])
  const regulatory = results.filter(r => r.category === 'regulatory')
  const confirmed = evidence.geometrySignature === regulatoryGeometrySignature(project)
  const update = (patch: Partial<RegulatoryEvidence>) => onChange?.({ ...project, regulatoryEvidence: { ...evidence, ...patch, geometrySignature: undefined } })
  const updateRoom = (id: string, patch: Partial<RoomRegulatoryEvidence>) => update({ rooms: { ...evidence.rooms, [id]: { ...evidence.rooms?.[id], ...patch } } })
  const updateParking = (id: string, patch: Partial<ParkingRegulatoryEvidence>) => update({ parking: { ...evidence.parking, [id]: { ...evidence.parking?.[id], ...patch } } })
  return <section aria-label="Normativa de Hermosillo" style={{ display: 'grid', gap: 14, minWidth: 0 }}>
    <div><h3>Normativa · Hermosillo</h3><p style={{ fontSize: 12, marginTop: 7 }}>Comprobaciones parciales con datos declarados. Geometría, normativa y revisión profesional se muestran por separado.</p></div>
    <div className="notice" style={{ margin: 0, fontSize: 12 }}>Este panel no emite un certificado de cumplimiento ni una autorización para construir. {regulatory.filter(r => r.status === 'unknown').length} criterios sin evaluar.</div>
    <details style={box}>
      <summary style={{ cursor: 'pointer', minHeight: 36, fontWeight: 800, fontSize: 13 }}>Datos para la comprobación</summary>
      <fieldset disabled={!onChange} style={{ border: 0, margin: 0, padding: '12px 0 0', display: 'grid', gap: 14, minWidth: 0 }}>
        <p style={{ fontSize: 12 }}>Las categorías del catálogo, los nombres de los espacios y el norte del dibujo no se toman como datos normativos. Completa solo lo que hayas comprobado.</p>
        <label>Municipio confirmado<select value={evidence.municipality ?? ''} onChange={e => update({ municipality: e.target.value as RegulatoryEvidence['municipality'] || undefined })}><option value="">Sin confirmar</option><option value="hermosillo">Hermosillo, Sonora</option><option value="other">Otro municipio</option></select></label>
        <label>Uso de la edificación<select value={evidence.buildingUse ?? ''} onChange={e => update({ buildingUse: e.target.value as RegulatoryEvidence['buildingUse'] || undefined })}><option value="">Sin confirmar</option><option value="housing">Habitacional</option><option value="other">Otro uso (requiere clasificación)</option></select></label>
        {project.rooms.map(room => {
          const r = evidence.rooms?.[room.id] ?? {}
          return <details key={room.id} style={box}><summary style={{ cursor: 'pointer', minHeight: 36, fontWeight: 700, fontSize: 13 }}>{room.name}</summary><div style={{ display: 'grid', gap: 12, paddingTop: 10 }}>
            <label>Uso confirmado del espacio<select value={r.use ?? ''} onChange={e => updateRoom(room.id, { use: e.target.value as RoomRegulatoryEvidence['use'] || undefined })}><option value="">Sin clasificar</option><option value="habitable">Pieza habitable: dormitorio, estancia, comedor, oficina o aula</option><option value="non-habitable">Pieza no habitable: baño, cocina, vestíbulo o pasillo</option><option value="other">Otro / requiere revisión</option></select></label>
            <label>Área interior neta (m²)<input type="number" min="0" step="0.01" value={r.netFloorAreaM2 ?? ''} onChange={e => updateRoom(room.id, { netFloorAreaM2: numeric(e.target.value) })} /></label>
            <label>Orientación geográfica de los vanos<select value={r.orientation ?? ''} onChange={e => updateRoom(room.id, { orientation: e.target.value as RoomRegulatoryEvidence['orientation'] || undefined })}><option value="">Sin confirmar / orientaciones distintas</option><option value="north">Norte</option><option value="south">Sur</option><option value="east-west-intermediate">Este, oeste o intermedia</option></select></label>
            <div style={row}><label>Ventana admisible para iluminación (m²)<input type="number" min="0" step="0.01" value={r.qualifyingWindowAreaM2 ?? ''} onChange={e => updateRoom(room.id, { qualifyingWindowAreaM2: numeric(e.target.value) })} /></label><label>Superficie libre de ventilación (m²)<input type="number" min="0" step="0.01" value={r.freeVentilationAreaM2 ?? ''} onChange={e => updateRoom(room.id, { freeVentilationAreaM2: numeric(e.target.value) })} /></label></div>
            <label style={{ flexDirection: 'row', alignItems: 'flex-start', fontWeight: 500 }}><input type="checkbox" style={{ width: 22, minWidth: 22, height: 22, marginTop: 2 }} checked={r.daylightConditionsConfirmed === true} onChange={e => updateRoom(room.id, { daylightConditionsConfirmed: e.target.checked })} /><span>Confirmo vanos en una sola orientación, comunicación directa al exterior o patio reglamentario, remetimiento admisible y separación de colindancia aplicable; no cuento bloques de vidrio. Revisé el artículo 16.</span></label>
            <label>Tipo de circulación<select value={r.circulation ?? ''} onChange={e => updateRoom(room.id, { circulation: e.target.value as RoomRegulatoryEvidence['circulation'] || undefined })}><option value="">No clasificada / no es pasillo</option><option value="private-housing">Pasillo interior de vivienda</option><option value="shared-housing">Corredor común a dos o más viviendas</option></select></label>
            {r.circulation && <><label>Ancho libre mínimo del recorrido (m)<input type="number" min="0" step="0.01" value={r.clearPassageWidthM ?? ''} onChange={e => updateRoom(room.id, { clearPassageWidthM: numeric(e.target.value) })} /><small>Descuenta muros, acabados y obstáculos. No uses la cota entre ejes.</small></label><label>Usuarios servidos por el pasillo<input type="number" min="1" step="1" value={r.occupants ?? ''} onChange={e => updateRoom(room.id, { occupants: numeric(e.target.value) })} /></label><label>¿Comunica la vía pública con un grupo de viviendas?<select value={r.connectsPublicWayToHousingGroup === undefined ? '' : String(r.connectsPublicWayToHousingGroup)} onChange={e => updateRoom(room.id, { connectsPublicWayToHousingGroup: e.target.value === '' ? undefined : e.target.value === 'true' })}><option value="">Sin confirmar</option><option value="false">No</option><option value="true">Sí · requiere artículo 9 II</option></select></label></>}
          </div></details>
        })}
        {project.siteFeatures?.filter(f => f.kind === 'parking').map(feature => {
          const p = evidence.parking?.[feature.id] ?? {}
          return <details key={feature.id} style={box}><summary style={{ cursor: 'pointer', minHeight: 36, fontSize: 13 }}>{feature.name} · Cajón</summary><div style={{ display: 'grid', gap: 12, paddingTop: 10 }}><label>Tipo de cajón ordinario<select value={p.type ?? ''} onChange={e => updateParking(feature.id, { type: e.target.value as ParkingRegulatoryEvidence['type'] || undefined })}><option value="">Sin clasificar / accesible</option><option value="large">Grande</option><option value="small">Chico</option></select></label><div style={row}><label>Ancho libre del cajón (m)<input type="number" min="0" step="0.01" value={p.clearWidthM ?? ''} onChange={e => updateParking(feature.id, { clearWidthM: numeric(e.target.value) })} /></label><label>Largo libre del cajón (m)<input type="number" min="0" step="0.01" value={p.clearDepthM ?? ''} onChange={e => updateParking(feature.id, { clearDepthM: numeric(e.target.value) })} /></label></div></div></details>
        })}
        <button type="button" className="secondary" disabled={confirmed} onClick={() => onChange?.({ ...project, regulatoryEvidence: { ...evidence, geometrySignature: regulatoryGeometrySignature(project) } })}>{confirmed ? 'Datos confirmados para este plano' : 'Confirmar datos para este plano'}</button>
        <small>Se guardan con el proyecto. Cambiar la geometría o estos datos exige volver a confirmarlos; nunca completa automáticamente datos faltantes.</small>
      </fieldset>
    </details>
    <details style={box}><summary style={{ cursor: 'pointer', minHeight: 36, fontWeight: 700, fontSize: 13 }}>Geometría del modelo</summary><Result result={results[0]} /></details>
    <div style={{ display: 'grid', gap: 10 }}>
      {project.rooms.map(room => <details key={room.id} style={box}><summary style={{ cursor: 'pointer', minHeight: 36, fontSize: 13, fontWeight: 700 }}>{room.name} · {results.filter(r => r.roomId === room.id && r.status === 'unknown').length} sin evaluar</summary><div style={{ display: 'grid', gap: 10 }}>{regulatory.filter(r => r.roomId === room.id).map(r => <Result key={r.id} result={r} />)}</div></details>)}
      {regulatory.filter(r => !r.roomId).map(r => <Result key={r.id} result={r} />)}
      {results.filter(r => r.category === 'professional').map(r => <Result key={r.id} result={r} />)}
    </div>
    <details style={box}><summary style={{ cursor: 'pointer', minHeight: 36, fontSize: 13, fontWeight: 700 }}>Fuentes y alcance</summary><p style={{ fontSize: 12 }}>Fuentes oficiales consultadas el {REGULATIONS_CHECKED_AT}. Reglamento municipal con última reforma indicada al 18/05/2026 y remisión a NTC-PA-2018 en su artículo 38. Los datos confirmados son declaraciones del usuario; no una verificación de obra.</p><a href={MUNICIPAL_REGULATION_URL} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12 }}>Reglamento municipal oficial</a><a href={CURRENT_REFORM_URL} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12 }}>Boletín Oficial · 18 de mayo de 2026</a><a href={NTC_ARCHITECTURE_URL} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12 }}>NTC-PA-2018 · Boletín Oficial · 3 de septiembre de 2018</a></details>
  </section>
}
