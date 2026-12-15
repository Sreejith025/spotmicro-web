import React, { useState } from 'react';
import { 
  AlertTriangle, 
  CheckCircle, 
  Cpu, 
  Flame, 
  Info, 
  Lock, 
  Radio, 
  Server, 
  Settings, 
  ShieldAlert, 
  Sliders 
} from 'lucide-react';
import { ConfigData, RobotStatus } from '../types';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { SimulatedBanner } from '../components/common/SimulatedBanner';
import { getOperatorToken, setOperatorToken, setSimulationScenario } from '../services/api';
import { socketService } from '../services/socket';

interface SettingsPageProps {
  status: RobotStatus | null;
  config: ConfigData | null;
  onRefreshAll: () => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  status,
  config,
  onRefreshAll,
}) => {
  const [activeScenario, setActiveScenario] = useState<string>(status?.active_scenario ?? 'nominal');
  const [applyingScenario, setApplyingScenario] = useState(false);
  const [scenarioSuccess, setScenarioSuccess] = useState<string | null>(null);
  const [tokenInput, setTokenInput] = useState<string>(getOperatorToken());
  const [tokenSaved, setTokenSaved] = useState<boolean>(false);

  const handleSaveToken = (e: React.FormEvent) => {
    e.preventDefault();
    setOperatorToken(tokenInput);
    socketService.updateAuth(tokenInput);
    setTokenSaved(true);
    setTimeout(() => setTokenSaved(false), 3000);
    onRefreshAll();
  };

  const handleClearToken = () => {
    setTokenInput('');
    setOperatorToken('');
    socketService.updateAuth('');
    setTokenSaved(true);
    setTimeout(() => setTokenSaved(false), 3000);
    onRefreshAll();
  };

  const handleSelectScenario = async (scenKey: string) => {
    setApplyingScenario(true);
    setScenarioSuccess(null);
    try {
      await setSimulationScenario(scenKey);
      setActiveScenario(scenKey);
      setScenarioSuccess(`Switched to scenario: ${scenKey}`);
      onRefreshAll();
    } catch (err: any) {
      alert(`Failed to set scenario: ${err.message}`);
    } finally {
      setApplyingScenario(false);
    }
  };

  const scenarios = config?.available_scenarios ?? [
    { key: 'nominal', name: 'Nominal / Clear Path', description: 'Hallway clear, sensors fresh, nominal state' },
    { key: 'person_ahead', name: 'Person in Path', description: 'Pedestrian in center corridor -> Safety STOP' },
    { key: 'obstacle_center', name: 'Center Obstacle', description: 'Obstacle at 45cm, right side clear -> AVOID_OBSTACLE (Right)' },
    { key: 'tilt_hazard', name: 'Severe Tilt / Tipping', description: 'Roll at 26 degrees -> Emergency STOP' },
    { key: 'sensor_fault', name: 'Sensor Fault (Rule 9)', description: 'Front ultrasonic disconnected -> WAIT (cannot assume clear)' },
    { key: 'both_blocked', name: 'Both Sides Blocked', description: 'Front caution and lateral obstacles -> STOP' },
  ];

  return (
    <div className="space-y-6">
      <SimulatedBanner status={status} />

      {/* Operator Authentication (Security Stage 1) */}
      <Card
        title="Operator Authentication (Security Stage 1)"
        subtitle="Manage Bearer token for commanding robot operations and WebSocket telemetry"
        action={
          <Badge variant={getOperatorToken() ? "teal" : "slate"} className="text-[10px]">
            {getOperatorToken() ? "TOKEN CONFIGURED" : "UNAUTHENTICATED"}
          </Badge>
        }
      >
        <form onSubmit={handleSaveToken} className="space-y-3 font-mono">
          <p className="text-xs text-slate-500">
            State-changing robot endpoints (movement commands, emergency stop, autonomous modes) require an
            operator Bearer token. Enter the token matching the backend <code className="text-fiery-teal">OPERATOR_API_TOKEN</code>:
          </p>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="Paste OPERATOR_API_TOKEN here..."
              className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-300 text-slate-800 rounded-lg focus:outline-hidden focus:ring-1 focus:ring-fiery-teal focus:border-fiery-teal"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="px-4 py-2 bg-fiery-teal text-white rounded-lg text-xs font-semibold hover:bg-fiery-teal-600 transition-colors shadow-2xs cursor-pointer"
              >
                Save Token
              </button>
              {tokenInput && (
                <button
                  type="button"
                  onClick={handleClearToken}
                  className="px-3 py-2 bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold hover:bg-slate-300 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          {tokenSaved && (
            <p className="text-xs text-fiery-teal font-semibold flex items-center gap-1">
              <CheckCircle className="w-3.5 h-3.5" /> Authentication token updated.
            </p>
          )}
        </form>
      </Card>

      {/* Interactive Scenario Injector */}
      <Card
        title="Interactive Simulation Scenario Injector"
        subtitle="Switch synthetic sensor environments to test decision engine safety rules"
        action={
          <Badge variant="amber" className="text-[10px]">
            SIMULATED
          </Badge>
        }
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-500 font-mono">
            Select a deterministic scenario below to test how the navigation decision engine and safety filters react in real time:
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {scenarios.map((scen) => {
              const isSelected = activeScenario === scen.key;
              return (
                <button
                  key={scen.key}
                  disabled={applyingScenario}
                  onClick={() => handleSelectScenario(scen.key)}
                  className={`p-3.5 rounded-xl border text-left font-mono transition-all flex flex-col justify-between shadow-2xs ${
                    isSelected
                      ? 'bg-fiery-teal-50 border-2 border-fiery-teal text-fiery-teal-950 shadow-sm'
                      : 'bg-slate-50 hover:bg-white hover:border-fiery-teal/40 border-slate-200 text-slate-700'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-xs uppercase tracking-wide">
                        {scen.name}
                      </span>
                      {isSelected && (
                        <span className="w-2 h-2 rounded-full bg-fiery-rust shadow-sm" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 leading-tight">
                      {scen.description}
                    </p>
                  </div>

                  <div className={`mt-3 text-[10px] uppercase font-bold ${isSelected ? 'text-fiery-rust font-extrabold' : 'text-fiery-teal'}`}>
                    {isSelected ? 'ACTIVE SCENARIO' : 'ACTIVATE SCENARIO →'}
                  </div>
                </button>
              );
            })}
          </div>

          {scenarioSuccess && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-mono text-xs flex items-center gap-2 shadow-2xs">
              <CheckCircle className="w-4 h-4 text-emerald-600" />
              <span>{scenarioSuccess}</span>
            </div>
          )}
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Safety Interlock Parameters */}
        <Card
          title="Engine Safety Thresholds"
          subtitle="Stage 1 & Stage 2 Navigation Parameters"
        >
          <div className="space-y-3 font-mono text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between shadow-2xs">
              <div>
                <span className="font-bold text-slate-800 block">FRONT EMERGENCY STOP DISTANCE</span>
                <span className="text-[10px] text-slate-500">Immediate ultrasonic proximity halt</span>
              </div>
              <span className="font-bold text-fiery-crimson">30.0 cm</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between shadow-2xs">
              <div>
                <span className="font-bold text-slate-800 block">FRONT CAUTION AVOIDANCE DISTANCE</span>
                <span className="text-[10px] text-slate-500">Initiate lateral clearance verification</span>
              </div>
              <span className="font-bold text-fiery-rust">65.0 cm</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between shadow-2xs">
              <div>
                <span className="font-bold text-slate-800 block">SIDE CLEARANCE THRESHOLD</span>
                <span className="text-[10px] text-slate-500">Minimum flank clearance required to turn</span>
              </div>
              <span className="font-bold text-fiery-teal">35.0 cm</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between shadow-2xs">
              <div>
                <span className="font-bold text-slate-800 block">MAX PERMISSIBLE ROLL & PITCH TILT</span>
                <span className="text-[10px] text-slate-500">Tip-over prevention limit</span>
              </div>
              <span className="font-bold text-fiery-crimson">±20.0°</span>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between shadow-2xs">
              <div>
                <span className="font-bold text-slate-800 block">DEAD-MAN COMMAND TIMEOUT</span>
                <span className="text-[10px] text-slate-500">Auto-halt when pipeline pauses</span>
              </div>
              <span className="font-bold text-fiery-teal">1.0 s</span>
            </div>
          </div>
        </Card>

        {/* Future Raspberry Pi 5 Integration Checklist */}
        <Card
          title="Hardware Deployment Checklist"
          subtitle="Roadmap before moving from Simulation to Real Robot"
        >
          <div className="space-y-3 font-mono text-xs">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1 shadow-2xs">
              <span className="text-fiery-teal font-bold block">1. ELEVATED TEST BENCH FIRST</span>
              <p className="text-[11px] text-slate-600 leading-tight">
                Initial hardware integration must take place with the quadruped body suspended on an elevated test stand (legs unloaded in the air).
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1 shadow-2xs">
              <span className="text-fiery-teal font-bold block">2. HC-SR04 VOLTAGE DIVIDERS</span>
              <p className="text-[11px] text-slate-600 leading-tight">
                Verify 1 kΩ / 2 kΩ resistor dividers on all HC-SR04 Echo pins to protect 3.3V Raspberry Pi 5 GPIO pins from 5V damage.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1 shadow-2xs">
              <span className="text-fiery-teal font-bold block">3. BNO055 I2C TELEMETRY</span>
              <p className="text-[11px] text-slate-600 leading-tight">
                Ensure hardware/imu.py I2C connection is verified before relying on pitch/roll tilt safety locks.
              </p>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1 shadow-2xs">
              <span className="text-fiery-teal font-bold block">4. PCA9685 SEPARATE 5V/6V SERVO POWER</span>
              <p className="text-[11px] text-slate-600 leading-tight">
                Never power the 12 digital servos directly from the Raspberry Pi 5V rail; use a dedicated external UBEC servo power rail.
              </p>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
};
