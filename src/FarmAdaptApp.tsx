import { Canvas } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { BarChart, Bar, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CloudSun, Droplets, Gauge, Leaf, Play, Save, Sprout, Tractor, Wind } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import './farm.css'

type CropType = 'fallow' | 'maize' | 'wheat' | 'soy'
type StrategyId = 'resilient' | 'yield' | 'water'

type TileData = {
  id: number
  x: number
  z: number
  crop: CropType
  growth: number
  hydration: number
  soil: number
  cover: number
  ready: boolean
  history: string[]
}

type ClimateSnapshot = {
  source: 'NASA POWER' | 'Simulated fallback'
  dayLabel: string
  temperature: number
  rainfall: number
  humidity: number
  wind: number
  evapotranspiration: number
  cloudCover: number
}

type HistoryEntry = {
  day: number
  water: number
  soil: number
  yield: number
}

type FarmState = {
  day: number
  strategy: StrategyId
  selectedTileId: number
  weather: ClimateSnapshot
  tiles: TileData[]
  history: HistoryEntry[]
  totalYield: number
}

type FarmActions = {
  setStrategy: (strategy: StrategyId) => void
  setWeather: (weather: ClimateSnapshot) => void
  selectTile: (tileId: number) => void
  plantCrop: (crop: Exclude<CropType, 'fallow'>) => void
  irrigate: () => void
  harvest: () => void
  advanceDay: () => void
  reset: () => void
}

const STORAGE_KEY = 'farm-adapt-3d-save-v1'

const cropCopy: Record<Exclude<CropType, 'fallow'>, string> = {
  maize: 'Milho',
  wheat: 'Trigo',
  soy: 'Soja',
}

const strategyConfig: Record<StrategyId, { label: string; summary: string; waterBias: number; soilBias: number; yieldBias: number }> = {
  resilient: {
    label: 'Resiliência',
    summary: 'Equilíbrio forte entre solo, água e cobertura vegetal.',
    waterBias: 1.15,
    soilBias: 1.3,
    yieldBias: 1,
  },
  yield: {
    label: 'Produtividade',
    summary: 'Foca em ganhos rápidos de rendimento por hectare.',
    waterBias: 1,
    soilBias: 1,
    yieldBias: 1.35,
  },
  water: {
    label: 'Água económica',
    summary: 'Minimiza stress hídrico e preserva a humidade do solo.',
    waterBias: 1.35,
    soilBias: 1.2,
    yieldBias: 1.08,
  },
}

const createTile = (id: number, x: number, z: number): TileData => ({
  id,
  x,
  z,
  crop: 'fallow',
  growth: 0,
  hydration: 68,
  soil: 74,
  cover: 12,
  ready: false,
  history: ['Terreno preparado'],
})

const createTileSet = () => Array.from({ length: 64 }, (_, index) => createTile(index, index % 8, Math.floor(index / 8)))

const makeFallbackWeather = (): ClimateSnapshot => ({
  source: 'Simulated fallback',
  dayLabel: '12 Jul 2026',
  temperature: 28,
  rainfall: 41,
  humidity: 58,
  wind: 12,
  evapotranspiration: 5.8,
  cloudCover: 62,
})

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

const readSavedState = (): Partial<FarmState> | null => {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) as Partial<FarmState> : null
  } catch {
    return null
  }
}

const createDefaultState = (): FarmState => {
  const tiles = createTileSet()
  return {
    day: 1,
    strategy: 'resilient',
    selectedTileId: 0,
    weather: makeFallbackWeather(),
    tiles,
    history: [{ day: 1, water: 68, soil: 74, yield: 0 }],
    totalYield: 0,
  }
}

const hydrateState = (): FarmState => {
  const defaults = createDefaultState()
  const saved = readSavedState()

  if (!saved) return defaults

  return {
    ...defaults,
    ...saved,
    tiles: saved.tiles && saved.tiles.length === 64 ? saved.tiles : defaults.tiles,
    weather: saved.weather ?? defaults.weather,
    history: saved.history && saved.history.length > 0 ? saved.history : defaults.history,
  }
}

const useFarmStore = create<FarmState & FarmActions>((set) => {
  const initial = hydrateState()

  return {
    ...initial,
    setStrategy: (strategy) => set((state) => ({ ...state, strategy })),
    setWeather: (weather) => set((state) => ({ ...state, weather })),
    selectTile: (selectedTileId) => set((state) => ({ ...state, selectedTileId })),
    plantCrop: (crop) => set((state) => {
      const tiles: TileData[] = state.tiles.map((tile) => {
        if (tile.id !== state.selectedTileId) return tile
        return {
          ...tile,
          crop,
          growth: 10,
          hydration: clamp(tile.hydration + 8, 0, 100),
          soil: clamp(tile.soil - 2, 0, 100),
          cover: 28,
          ready: false,
          history: [...tile.history, `Plantado: ${cropCopy[crop]}`],
        }
      })

      return { ...state, tiles }
    }),
    irrigate: () => set((state) => {
      const tiles: TileData[] = state.tiles.map((tile) => {
        if (tile.id !== state.selectedTileId) return tile
        return {
          ...tile,
          hydration: clamp(tile.hydration + 26, 0, 100),
          soil: clamp(tile.soil + 8, 0, 100),
          cover: clamp(tile.cover + 12, 0, 100),
          history: [...tile.history, 'Irrigação aplicada'],
        }
      })

      return { ...state, tiles }
    }),
    harvest: () => set((state) => {
      const selectedTile = state.tiles.find((tile) => tile.id === state.selectedTileId)
      if (!selectedTile || !selectedTile.ready || selectedTile.crop === 'fallow') return state

      const cropName = cropCopy[selectedTile.crop as Exclude<CropType, 'fallow'>]
      const nextTotalYield = state.totalYield + Math.round(selectedTile.growth * 0.9 + selectedTile.soil * 0.15)
      const tiles: TileData[] = state.tiles.map((tile) => {
        if (tile.id !== state.selectedTileId) return tile
        return {
          ...tile,
          crop: 'fallow',
          growth: 0,
          hydration: clamp(tile.hydration - 12, 0, 100),
          soil: clamp(tile.soil + 10, 0, 100),
          cover: 10,
          ready: false,
          history: [...tile.history, `Colheita concluída (${cropName})`],
        }
      })

      return { ...state, tiles, totalYield: nextTotalYield }
    }),
    advanceDay: () => set((state) => {
      const strategy = strategyConfig[state.strategy]
      const nextTiles: TileData[] = state.tiles.map((tile) => {
        let nextGrowth = tile.growth
        let nextHydration = tile.hydration
        let nextSoil = tile.soil
        let nextCover = tile.cover

        const rainfallFactor = state.weather.rainfall / 100
        const droughtPressure = clamp((30 - state.weather.temperature) / 15, 0, 1)
        const waterStress = clamp(1 - nextHydration / 100 + rainfallFactor * 0.2, 0, 1)

        if (tile.crop !== 'fallow') {
          const baseGrowthGain = 13 + rainfallFactor * 14 + (state.weather.humidity / 90) * 4 - (state.weather.evapotranspiration / 8)
          const strategyBoost = strategy.yieldBias * (1 + strategy.waterBias * 0.12)
          const hydrationPenalty = nextHydration < 42 ? 12 : 0
          nextGrowth = clamp(nextGrowth + baseGrowthGain * strategyBoost - hydrationPenalty - droughtPressure * 10, 0, 100)
          nextHydration = clamp(nextHydration - (11 - state.weather.rainfall / 12) * strategy.waterBias + state.weather.rainfall * 0.08, 0, 100)
          nextSoil = clamp(nextSoil - 2.5 + (state.weather.rainfall > 35 ? 1.5 : 0) + (tile.cover > 50 ? 1.2 : 0), 0, 100)
          nextCover = clamp(nextCover + (nextGrowth > 50 ? 22 : 8) - waterStress * 12, 8, 100)
        } else {
          nextHydration = clamp(nextHydration - (8 - state.weather.rainfall / 15) + 2.8, 0, 100)
          nextSoil = clamp(nextSoil + 3.5 * strategy.soilBias + rainfallFactor * 7, 0, 100)
          nextCover = clamp(nextCover + 4, 0, 100)
        }

        const ready = tile.crop !== 'fallow' && nextGrowth >= 82

        return {
          ...tile,
          growth: Number(nextGrowth.toFixed(1)),
          hydration: Number(nextHydration.toFixed(1)),
          soil: Number(nextSoil.toFixed(1)),
          cover: Number(nextCover.toFixed(1)),
          ready,
          history: ready && !tile.ready ? [...tile.history, 'Pronto para colheita'] : tile.history,
        }
      })

      const averageWater = nextTiles.reduce((sum, tile) => sum + tile.hydration, 0) / nextTiles.length
      const averageSoil = nextTiles.reduce((sum, tile) => sum + tile.soil, 0) / nextTiles.length
      const totalYield = nextTiles.reduce((sum, tile) => sum + (tile.crop === 'fallow' ? 0 : tile.growth * 0.24), 0)

      return {
        ...state,
        day: state.day + 1,
        tiles: nextTiles,
        history: [
          ...state.history,
          {
            day: state.day + 1,
            water: Number(averageWater.toFixed(1)),
            soil: Number(averageSoil.toFixed(1)),
            yield: Number(totalYield.toFixed(1)),
          },
        ].slice(-9),
      }
    }),
    reset: () => set(() => ({ ...createDefaultState() })),
  }
})

const loadLiveNASAData = async (): Promise<ClimateSnapshot> => {
  const url = new URL('https://power.larc.nasa.gov/api/temporal/daily/point')
  url.searchParams.set('latitude', '24.26')
  url.searchParams.set('longitude', '32.18')
  url.searchParams.set('community', 'RE')
  url.searchParams.set('parameters', 'T2M,PRECTOTCORR,RELHUM_2M,WS10M')
  url.searchParams.set('start', '20260601')
  url.searchParams.set('end', '20260630')
  url.searchParams.set('format', 'JSON')

  try {
    const response = await fetch(url.toString())
    if (!response.ok) throw new Error('NASA request failed')

    const data = await response.json() as {
      properties?: { parameter?: Record<string, Record<string, number>> }
    }

    const metrics = data.properties?.parameter ?? {}
    const days = Object.keys(metrics.T2M ?? {})
    const latestDay = days[days.length - 1]
    const latestTemp = metrics.T2M?.[latestDay] ?? 28
    const latestRain = metrics.PRECTOTCORR?.[latestDay] ?? 30
    const latestHumidity = metrics.RELHUM_2M?.[latestDay] ?? 58
    const latestWind = metrics.WS10M?.[latestDay] ?? 11

    return {
      source: 'NASA POWER',
      dayLabel: new Date(`${latestDay.slice(0, 4)}-${latestDay.slice(4, 6)}-${latestDay.slice(6, 8)}`).toLocaleDateString('pt-PT', { day: '2-digit', month: 'short', year: 'numeric' }),
      temperature: Number((latestTemp / 10).toFixed(1)),
      rainfall: Number((latestRain).toFixed(1)),
      humidity: Number((latestHumidity / 1).toFixed(1)),
      wind: Number((latestWind / 10).toFixed(1)),
      evapotranspiration: 5.9,
      cloudCover: 63,
    }
  } catch {
    return makeFallbackWeather()
  }
}

function FarmAdaptApp() {
  const state = useFarmStore()
  const selectedTile = useMemo(
    () => state.tiles.find((tile) => tile.id === state.selectedTileId) ?? state.tiles[0],
    [state.selectedTileId, state.tiles],
  )

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        day: state.day,
        strategy: state.strategy,
        selectedTileId: state.selectedTileId,
        weather: state.weather,
        tiles: state.tiles,
        history: state.history,
        totalYield: state.totalYield,
      }))
    }
  }, [state])

  useEffect(() => {
    let alive = true
    void loadLiveNASAData().then((weather) => {
      if (alive) {
        useFarmStore.getState().setWeather(weather)
      }
    })
    return () => {
      alive = false
    }
  }, [])

  const healthLabel = selectedTile.ready
    ? 'Pronta para colheita'
    : selectedTile.crop === 'fallow'
      ? 'Sem cultura ativa'
      : selectedTile.growth > 70
        ? 'Crescimento forte'
        : selectedTile.growth > 35
          ? 'Estádio médio'
          : 'Recuperação necessária'

  const waterScore = Math.round((selectedTile.hydration + selectedTile.soil) / 2)
  const strategyMeta = strategyConfig[state.strategy]
  const chartData = state.history
  const rotationBenchmarks = [
    {
      id: 'resilient',
      label: 'Rotação resiliente',
      detail: 'Milho → cobertura → soja',
      expectedYield: '1.18x',
      risk: 'Baixo risco climático',
    },
    {
      id: 'yield',
      label: 'Rotação orientada a produção',
      detail: 'Milho contínuo + trigo de cobertura',
      expectedYield: '1.31x',
      risk: 'Risco moderado',
    },
    {
      id: 'water',
      label: 'Rotação eficiente em água',
      detail: 'Soja → trigo → pousio',
      expectedYield: '1.09x',
      risk: 'Muito baixo consumo hídrico',
    },
  ] as const

  return (
    <div className="farm-shell">
      <header className="farm-toolbar">
        <div className="brand-wrap">
          <div className="brand-mark">F</div>
          <div>
            <p className="eyebrow">NASA SPACE APPS CHALLENGE 2026</p>
            <h1>FARM ADAPT 3D</h1>
          </div>
        </div>

        <div className="toolbar-actions">
          <div className="toolbar-chip">
            <span className="chip-dot" />
            {state.weather.source}
          </div>
          <button type="button" className="action-button action-button-subtle" onClick={() => useFarmStore.getState().reset()}>
            <Save size={14} />
            Reset
          </button>
        </div>
      </header>

      <main className="farm-layout">
        <aside className="panel panel-left">
          <div className="panel-header">
            <p>Estratégia</p>
            <strong>{strategyMeta.label}</strong>
          </div>

          <div className="strategy-grid">
            {(Object.keys(strategyConfig) as StrategyId[]).map((strategyId) => (
              <button
                key={strategyId}
                type="button"
                className={`strategy-card ${state.strategy === strategyId ? 'active' : ''}`}
                onClick={() => useFarmStore.getState().setStrategy(strategyId)}
              >
                <span>{strategyConfig[strategyId].label}</span>
                <small>{strategyConfig[strategyId].summary}</small>
              </button>
            ))}
          </div>

          <div className="stats-box stats-box-highlight">
            <div>
              <span>Dia agrícola</span>
              <strong>{state.day}</strong>
            </div>
            <div>
              <span>Produção</span>
              <strong>{state.totalYield} kg</strong>
            </div>
          </div>

          <div className="stats-list">
            <div>
              <CloudSun size={16} />
              <span>Temp.</span>
              <strong>{state.weather.temperature}°C</strong>
            </div>
            <div>
              <Droplets size={16} />
              <span>Chuva</span>
              <strong>{state.weather.rainfall} mm</strong>
            </div>
            <div>
              <Wind size={16} />
              <span>Vento</span>
              <strong>{state.weather.wind} m/s</strong>
            </div>
          </div>
        </aside>

        <section className="farm-stage panel">
          <div className="stage-header">
            <div>
              <p>Campo principal</p>
              <h2>Quadrícula agrícola 8 × 8</h2>
            </div>
            <button type="button" className="action-button" onClick={() => useFarmStore.getState().advanceDay()}>
              <Play size={14} />
              Próximo dia
            </button>
          </div>

          <div className="stage-canvas">
            <Canvas camera={{ position: [10, 11, 10], fov: 35 }} shadows>
              <color attach="background" args={['#b9e1f4']} />
              <ambientLight intensity={1.6} />
              <directionalLight castShadow position={[9, 12, 6]} intensity={1.8} shadow-mapSize={[1024, 1024]} />
              <group position={[-3.2, 0, -3.2]} rotation={[0, Math.PI / 4, 0]}>
                <mesh position={[0, -0.37, 0]} receiveShadow>
                  <boxGeometry args={[12, 0.7, 12]} />
                  <meshStandardMaterial color="#d7b98e" roughness={1} />
                </mesh>

                {state.tiles.map((tile) => {
                  const selected = tile.id === state.selectedTileId
                  const color = tile.crop === 'fallow'
                    ? '#91633D'
                    : tile.hydration > 55
                      ? '#7d9d49'
                      : '#9b6f3d'

                  return (
                    <group
                      key={tile.id}
                      position={[tile.x - 3.5, 0, tile.z - 3.5]}
                      onPointerDown={() => useFarmStore.getState().selectTile(tile.id)}
                    >
                      <mesh position={[0, 0.05, 0]} receiveShadow>
                        <boxGeometry args={[0.9, 0.12, 0.9]} />
                        <meshStandardMaterial color={color} roughness={0.92} metalness={0.04} />
                      </mesh>

                      {selected && (
                        <mesh position={[0, 0.15, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                          <ringGeometry args={[0.42, 0.56, 32]} />
                          <meshBasicMaterial color="#f7f5ee" transparent opacity={0.9} />
                        </mesh>
                      )}

                      {tile.crop !== 'fallow' && (
                        <group position={[0, 0.18, 0]}>
                          {tile.crop === 'maize' && (
                            <>
                              <mesh position={[0, 0.26 + tile.growth / 180, 0]} castShadow>
                                <cylinderGeometry args={[0.07, 0.09, 0.9, 10]} />
                                <meshStandardMaterial color="#8a5c28" />
                              </mesh>
                              <mesh position={[0.12, 0.55 + tile.growth / 170, 0.05]} castShadow rotation={[0, 0, -0.7]}>
                                <coneGeometry args={[0.18, 0.55, 12]} />
                                <meshStandardMaterial color="#6faf45" />
                              </mesh>
                              <mesh position={[-0.12, 0.55 + tile.growth / 170, -0.04]} castShadow rotation={[0, 0, 0.7]}>
                                <coneGeometry args={[0.18, 0.55, 12]} />
                                <meshStandardMaterial color="#5e9d3d" />
                              </mesh>
                            </>
                          )}

                          {tile.crop === 'wheat' && (
                            <>
                              {[0, 0.1, -0.1].map((offset) => (
                                <mesh key={offset} position={[offset, 0.22 + tile.growth / 180, 0.1]} castShadow rotation={[0, 0, -0.2]}>
                                  <cylinderGeometry args={[0.035, 0.05, 0.8, 8]} />
                                  <meshStandardMaterial color="#c9a24d" />
                                </mesh>
                              ))}
                              <mesh position={[0, 0.7 + tile.growth / 170, 0.1]} castShadow>
                                <sphereGeometry args={[0.16, 10, 10]} />
                                <meshStandardMaterial color="#d3d56d" />
                              </mesh>
                            </>
                          )}

                          {tile.crop === 'soy' && (
                            <>
                              {[0, 0.17, -0.17].map((offset) => (
                                <mesh key={offset} position={[offset, 0.25 + tile.growth / 190, 0.04]} castShadow>
                                  <cylinderGeometry args={[0.03, 0.048, 0.7, 8]} />
                                  <meshStandardMaterial color="#8a7a36" />
                                </mesh>
                              ))}
                              <mesh position={[0, 0.62 + tile.growth / 170, -0.02]} castShadow>
                                <sphereGeometry args={[0.12, 12, 12]} />
                                <meshStandardMaterial color="#8bbb47" />
                              </mesh>
                            </>
                          )}
                        </group>
                      )}
                    </group>
                  )
                })}

                <mesh position={[0, 0.08, 0]} receiveShadow>
                  <boxGeometry args={[1, 0.2, 1]} />
                  <meshStandardMaterial color="#4faad1" opacity={0.76} transparent />
                </mesh>
              </group>

              <OrbitControls enablePan={false} maxPolarAngle={Math.PI / 2.2} minDistance={8} maxDistance={18} />
            </Canvas>
          </div>
        </section>

        <aside className="panel panel-right">
          <div className="panel-header">
            <p>Parcela selecionada</p>
            <strong>{selectedTile.x}, {selectedTile.z}</strong>
          </div>

          <div className="tile-summary">
            <div className="tile-pill">{selectedTile.crop === 'fallow' ? 'Terreno em repouso' : cropCopy[selectedTile.crop]}</div>
            <div className="tile-health">{healthLabel}</div>
          </div>

          <div className="metric-stack">
            <div>
              <span>Humidade</span>
              <strong>{Math.round(selectedTile.hydration)}%</strong>
            </div>
            <div>
              <span>Solo</span>
              <strong>{Math.round(selectedTile.soil)}%</strong>
            </div>
            <div>
              <span>Cobertura</span>
              <strong>{Math.round(selectedTile.cover)}%</strong>
            </div>
            <div>
              <span>Estado</span>
              <strong>{Math.round(selectedTile.growth)}%</strong>
            </div>
          </div>

          <div className="quick-actions">
            <button type="button" className="action-button" onClick={() => useFarmStore.getState().irrigate()}>
              <Droplets size={14} />
              Irrigar
            </button>
            <button type="button" className="action-button action-button-subtle" onClick={() => useFarmStore.getState().harvest()}>
              <Tractor size={14} />
              Colher
            </button>
          </div>

          <div className="plant-grid">
            {(['maize', 'wheat', 'soy'] as Exclude<CropType, 'fallow'>[]).map((crop) => (
              <button key={crop} type="button" className="plant-button" onClick={() => useFarmStore.getState().plantCrop(crop)}>
                <Sprout size={14} />
                {cropCopy[crop]}
              </button>
            ))}
          </div>

          <div className="score-panel">
            <div className="score-title"><Gauge size={16} /> <span>Índice da parcela</span></div>
            <strong>{waterScore}%</strong>
            <small>Baseado em humidade, solo e cobertura ativa.</small>
          </div>
        </aside>
      </main>

      <section className="dashboard-grid">
        <div className="panel chart-panel">
          <div className="panel-header">
            <p>Clima</p>
            <strong>{state.weather.dayLabel}</strong>
          </div>

          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#d4d7d3" />
                <XAxis dataKey="day" stroke="#556" />
                <YAxis stroke="#556" tickCount={5} />
                <Tooltip />
                <Line type="monotone" dataKey="water" stroke="#4faad1" strokeWidth={3} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="soil" stroke="#91633D" strokeWidth={2} dot={{ r: 2 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="panel chart-panel">
          <div className="panel-header">
            <p>Produção</p>
            <strong>Rendimento por ciclo</strong>
          </div>

          <div className="chart-wrap">
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#d4d7d3" />
                <XAxis dataKey="day" stroke="#556" />
                <YAxis stroke="#556" />
                <Tooltip />
                <Bar dataKey="yield" fill="#6faf45" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="rotation-panel panel">
        <div className="panel-header">
          <p>Comparação</p>
          <strong>Estratégias de rotação</strong>
        </div>

        <div className="rotation-grid">
          {rotationBenchmarks.map((rotation) => (
            <button
              key={rotation.id}
              type="button"
              className={`rotation-card ${state.strategy === rotation.id ? 'selected' : ''}`}
              onClick={() => useFarmStore.getState().setStrategy(rotation.id as StrategyId)}
            >
              <span className="rotation-title">{rotation.label}</span>
              <strong>{rotation.expectedYield}</strong>
              <small>{rotation.detail}</small>
              <em>{rotation.risk}</em>
            </button>
          ))}
        </div>
      </section>

      <footer className="footer-note">
        <Leaf size={15} />
        Os dados climáticos usam referência da NASA POWER quando disponível; em caso de indisponibilidade, a aplicação mantém a simulação local e segura para continuar a exploração.
      </footer>
    </div>
  )
}

export default FarmAdaptApp
