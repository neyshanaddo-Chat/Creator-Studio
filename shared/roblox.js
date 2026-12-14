/**
 * Roblox build of a Game Studio game. The tile levels become anchored parts laid out side by side
 * (1 tile = 4 studs, the level's front faces +Z), tagged with CollectionService tags that the
 * generated Luau game systems use. The output is a Rojo 7 project (default.project.json, .luau
 * scripts and a .model.json map), and the same instance tree can be written as an .rbxlx place
 * file that opens directly in Roblox Studio.
 *
 * Formats follow the Rojo documentation (project format, sync details, property syntax) and the
 * Roblox XML place format; generated projects are checked with `rojo build` in development.
 */
import { STUDS_PER_TILE, isSolid, enemyRange, tileAt, GENERATED_SCRIPT_NAMES } from './game.js';

const T = STUDS_PER_TILE;
const LEVEL_GAP = 40;
const r3 = (n) => Math.round(n * 1000) / 1000;
export const hexToColor3 = (hex) => [1, 3, 5].map((i) => r3(parseInt(hex.slice(i, i + 2), 16) / 255));

/** Merges cells of one character into rectangles: rows first, then identical spans downwards. */
function mergeRects(rows, ch) {
  const H = rows.length, W = rows[0].length;
  const used = rows.map(() => new Array(W).fill(false));
  const out = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (used[y][x] || rows[y][x] !== ch) continue;
      let w = 1;
      while (x + w < W && rows[y][x + w] === ch && !used[y][x + w]) w++;
      let h = 1;
      outer: while (y + h < H) {
        for (let k = 0; k < w; k++) if (rows[y + h][x + k] !== ch || used[y + h][x + k]) break outer;
        h++;
      }
      for (let yy = y; yy < y + h; yy++) for (let k = 0; k < w; k++) used[yy][x + k] = true;
      out.push({ x, y, w, h });
    }
  }
  return out;
}

/** Where each level sits along X (studs) and the stage numbers of its start and checkpoints. */
export function layout(game) {
  let offset = 0;
  let stage = 0;
  return game.levels.map((l, i) => {
    const W = l.rows[0].length, H = l.rows.length;
    const startStage = stage++;
    const checkpoints = [];
    for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (l.rows[y][x] === 'C') checkpoints.push({ x, y, stage: stage++ });
    const out = { level: l, index: i, offsetX: offset, W, H, startStage, checkpoints };
    offset += W * T + LEVEL_GAP;
    return out;
  });
}

/** World position (studs) of the centre of tile (x, y) in a laid-out level. */
const cellCenter = (L, x, y) => [L.offsetX + x * T + T / 2, (L.H - 1 - y) * T + T / 2, 0];
const cellBottom = (L, y) => (L.H - 1 - y) * T;

/**
 * Parts of the Roblox map, as plain descriptions: { name, className, position, size, color,
 * material, shape, transparency, canCollide, tags, attributes, level }.
 */
export function buildParts(game) {
  const { theme } = game;
  const sys = game.roblox.systems;
  const D = game.roblox.depth;
  const parts = [];
  const add = (p) => parts.push({ className: 'Part', transparency: 0, canCollide: true, tags: [], attributes: {}, material: 'SmoothPlastic', ...p });
  for (const L of layout(game)) {
    const { level: l, index: li, W, H } = L;
    const lvl = `L${li + 1}`;
    for (const [ch, name, color, material] of [['#', 'Ground', theme.ground, theme.groundMaterial], ['=', 'Block', theme.block, theme.blockMaterial]]) {
      for (const r of mergeRects(l.rows, ch)) {
        add({ level: li, name, size: [r.w * T, r.h * T, D], position: [L.offsetX + (r.x + r.w / 2) * T, (H - r.y - r.h / 2) * T, 0], color, material });
      }
    }
    for (const r of mergeRects(l.rows, '^')) {
      add({ level: li, name: 'Hazard', size: [r.w * T, r.h * T, D], position: [L.offsetX + (r.x + r.w / 2) * T, (H - r.y - r.h / 2) * T, 0], color: theme.hazard, material: 'Neon', tags: sys.hazards ? ['KillPart'] : [] });
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const ch = l.rows[y][x];
        const c = cellCenter(L, x, y);
        const bottom = cellBottom(L, y);
        if (ch === 'o') add({ level: li, name: 'Coin', className: 'Part', shape: 'Ball', size: [2.5, 2.5, 2.5], position: c, color: theme.coin, material: 'Neon', canCollide: false, tags: sys.coins ? ['Coin'] : [] });
        else if (ch === 'S') {
          if (li === 0) add({ level: li, name: 'Start', className: 'SpawnLocation', size: [T, 0.4, Math.min(D, 6)], position: [c[0], bottom + 0.2, 0], color: theme.accent, tags: ['Spawn', 'Checkpoint'], attributes: { Stage: L.startStage, Level: li + 1 }, spawn: true });
          else add({ level: li, name: `${lvl}Start`, size: [T, 0.4, Math.min(D, 6)], position: [c[0], bottom + 0.2, 0], color: theme.accent, tags: ['Spawn', 'Checkpoint'], attributes: { Stage: L.startStage, Level: li + 1 } });
        } else if (ch === 'C') {
          const cp = L.checkpoints.find((k) => k.x === x && k.y === y);
          add({ level: li, name: `Checkpoint${cp.stage}`, size: [T, 0.4, Math.min(D, 6)], position: [c[0], bottom + 0.2, 0], color: theme.accent, material: 'Neon', tags: sys.checkpoints ? ['Checkpoint'] : [], attributes: { Stage: cp.stage, Level: li + 1 } });
        } else if (ch === 'G') {
          add({ level: li, name: 'Goal', size: [T, 6, Math.min(D, 6)], position: [c[0], bottom + 3, 0], color: theme.accent, material: 'Neon', transparency: 0.4, canCollide: false, tags: sys.goal ? ['Goal'] : [], attributes: { Level: li + 1 } });
        } else if (ch === 'E') {
          const rng = enemyRange(l.rows, x, y);
          add({ level: li, name: 'Enemy', size: [3, 3, 3], position: [c[0], bottom + 1.5, 0], color: theme.enemy, material: 'Neon', canCollide: false, tags: sys.enemies ? ['Enemy', 'KillPart'] : [], attributes: { MinX: r3(L.offsetX + rng.from * T + 1.5), MaxX: r3(L.offsetX + (rng.to + 1) * T - 1.5) } });
        } else if (ch === 'J') {
          add({ level: li, name: 'JumpPad', size: [T, 1, Math.min(D, 6)], position: [c[0], bottom + 0.5, 0], color: theme.accent, material: 'Neon', tags: sys.jumpPads ? ['JumpPad'] : [], attributes: { Power: game.physics.jumpPadPower } });
        }
      }
    }
    if (sys.sideWalls) {
      for (const side of [1, -1]) add({ level: li, name: side > 0 ? 'FrontWall' : 'BackWall', size: [W * T, H * T + 24, 1], position: [L.offsetX + (W * T) / 2, (H * T + 24) / 2, side * (D / 2 + 0.5)], color: '#ffffff', transparency: 1 });
    }
    if (sys.hazards) add({ level: li, name: 'KillFloor', size: [W * T + LEVEL_GAP, 2, D + 60], position: [L.offsetX + (W * T) / 2, -24, 0], color: theme.hazard, transparency: 1, canCollide: false, tags: ['KillPart'] });
  }
  for (const p of parts) { p.position = p.position.map(r3); p.size = p.size.map(r3); }
  return parts;
}

// ---------- Luau ----------

const lua = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;

const HEADER = (what) => `-- ${what}\n-- Generated by Creative Studio. Edit freely; regenerating the build replaces this file.\n`;

const CHARACTER_HELPERS = `local function playerFromHit(hit: BasePart): Player?
	local character = hit:FindFirstAncestorOfClass("Model")
	if not character then
		return nil
	end
	local humanoid = character:FindFirstChildOfClass("Humanoid")
	if not humanoid or humanoid.Health <= 0 then
		return nil
	end
	return Players:GetPlayerFromCharacter(character)
end
`;

const onTagged = `local function onTagged(tag: string, setup: (Instance) -> ())
	for _, instance in CollectionService:GetTagged(tag) do
		task.spawn(setup, instance)
	end
	CollectionService:GetInstanceAddedSignal(tag):Connect(setup)
end
`;

const findStage = `local function checkpointFor(stage: number): BasePart?
	for _, part in CollectionService:GetTagged("Checkpoint") do
		if part:IsA("BasePart") and part:GetAttribute("Stage") == stage then
			return part
		end
	end
	return nil
end
`;

/** Generated scripts for the enabled systems: { name, kind: server | client | module, source }. */
export function systemScripts(game) {
  const sys = game.roblox.systems;
  const P = game.physics;
  const L = layout(game);
  const out = [];
  out.push({
    name: 'Config', kind: 'module', source: `${HEADER('Game settings shared by the server and client scripts.')}
return {
	Title = ${lua(game.title || 'Untitled game')},
	WalkSpeed = ${P.walkSpeed},
	JumpPower = ${P.jumpPower},
	Gravity = ${P.gravity},
	JumpPadPower = ${P.jumpPadPower},
	EnemySpeed = ${P.enemySpeed},
	CoinValue = ${game.roblox.coinValue},
	CoinRespawn = ${game.roblox.coinRespawn},
	RespawnTime = ${game.roblox.respawnTime},
	SaveData = ${sys.saveData ? 'true' : 'false'},
	LevelCount = ${L.length},
	-- Stage number of the start of each level.
	LevelStartStages = { ${L.map((x) => x.startStage).join(', ')} },
}
`,
  });

  out.push({
    name: 'PlayerData', kind: 'server', source: `${HEADER('Creates leaderstats (Stage, Coins, Wins) and, when saving is on, loads and saves them with a DataStore.')}
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Config"))

local store: DataStore? = nil
if Config.SaveData then
	local DataStoreService = game:GetService("DataStoreService")
	local ok, result = pcall(function()
		return DataStoreService:GetDataStore("PlayerData_v1")
	end)
	if ok then
		store = result
	else
		warn("Saving is off: " .. tostring(result))
	end
end

local loaded: { [Player]: boolean } = {}

local function addStat(folder: Folder, name: string, value: number)
	local stat = Instance.new("IntValue")
	stat.Name = name
	stat.Value = value
	stat.Parent = folder
end

local function onPlayerAdded(player: Player)
	local saved = nil
	if store then
		local ok, data = pcall(function()
			return store:GetAsync("player_" .. player.UserId)
		end)
		if ok and type(data) == "table" then
			saved = data
		elseif not ok then
			warn("Could not load data for " .. player.Name .. ": " .. tostring(data))
		end
	end
	local stats = Instance.new("Folder")
	stats.Name = "leaderstats"
	addStat(stats, "Stage", if saved and type(saved.Stage) == "number" then saved.Stage else 0)
	addStat(stats, "Coins", if saved and type(saved.Coins) == "number" then saved.Coins else 0)
	addStat(stats, "Wins", if saved and type(saved.Wins) == "number" then saved.Wins else 0)
	stats.Parent = player
	loaded[player] = true
end

local function save(player: Player)
	if not store or not loaded[player] then
		return
	end
	local stats = player:FindFirstChild("leaderstats")
	if not stats then
		return
	end
	local data = {
		Stage = stats:FindFirstChild("Stage").Value,
		Coins = stats:FindFirstChild("Coins").Value,
		Wins = stats:FindFirstChild("Wins").Value,
	}
	local ok, err = pcall(function()
		store:SetAsync("player_" .. player.UserId, data)
	end)
	if not ok then
		warn("Could not save data for " .. player.Name .. ": " .. tostring(err))
	end
end

Players.PlayerAdded:Connect(onPlayerAdded)
for _, player in Players:GetPlayers() do
	task.spawn(onPlayerAdded, player)
end

Players.PlayerRemoving:Connect(function(player)
	save(player)
	loaded[player] = nil
end)

game:BindToClose(function()
	for _, player in Players:GetPlayers() do
		task.spawn(save, player)
	end
	task.wait(2)
end)
`,
  });

  if (sys.checkpoints) out.push({
    name: 'Checkpoints', kind: 'server', source: `${HEADER('Touching a checkpoint saves the stage; players respawn at their stage.')}
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local GameMessage = ReplicatedStorage:WaitForChild("Shared"):WaitForChild("GameMessage")

${CHARACTER_HELPERS}
${onTagged}
${findStage}
onTagged("Checkpoint", function(part)
	if not part:IsA("BasePart") then
		return
	end
	part.Touched:Connect(function(hit)
		local player = playerFromHit(hit)
		local stats = player and player:FindFirstChild("leaderstats")
		local stage = part:GetAttribute("Stage")
		if not stats or type(stage) ~= "number" then
			return
		end
		local current = stats:FindFirstChild("Stage")
		if current and stage > current.Value then
			current.Value = stage
			GameMessage:FireClient(player, "Checkpoint! Stage " .. stage)
		end
	end)
end)

local function onCharacterAdded(player: Player, character: Model)
	local stats = player:WaitForChild("leaderstats", 10)
	local root = character:WaitForChild("HumanoidRootPart", 10)
	if not stats or not root then
		return
	end
	local stage = stats:FindFirstChild("Stage")
	if not stage or stage.Value <= 0 then
		return
	end
	local part = checkpointFor(stage.Value)
	if part then
		task.wait() -- let the default spawn finish first
		character:PivotTo(part.CFrame + Vector3.new(0, 4, 0))
	end
end

local function onPlayerAdded(player: Player)
	player.CharacterAdded:Connect(function(character)
		onCharacterAdded(player, character)
	end)
	if player.Character then
		task.spawn(onCharacterAdded, player, player.Character)
	end
end

Players.PlayerAdded:Connect(onPlayerAdded)
for _, player in Players:GetPlayers() do
	onPlayerAdded(player)
end
`,
  });

  if (sys.coins) out.push({
    name: 'Coins', kind: 'server', source: `${HEADER('Coins add to the Coins stat and come back after CoinRespawn seconds (0 = never).')}
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Config"))

${CHARACTER_HELPERS}
${onTagged}
onTagged("Coin", function(coin)
	if not coin:IsA("BasePart") then
		return
	end
	local visible = coin.Transparency
	local taken = false
	coin.Touched:Connect(function(hit)
		if taken then
			return
		end
		local player = playerFromHit(hit)
		local stats = player and player:FindFirstChild("leaderstats")
		local coins = stats and stats:FindFirstChild("Coins")
		if not coins then
			return
		end
		taken = true
		coins.Value += Config.CoinValue
		coin.Transparency = 1
		if Config.CoinRespawn > 0 then
			task.delay(Config.CoinRespawn, function()
				coin.Transparency = visible
				taken = false
			end)
		end
	end)
end)
`,
  });

  if (sys.hazards || sys.enemies) out.push({
    name: 'Hazards', kind: 'server', source: `${HEADER('Parts tagged KillPart (hazards, enemies and the kill floor) reset the player who touches them.')}
local CollectionService = game:GetService("CollectionService")

${onTagged}
onTagged("KillPart", function(part)
	if not part:IsA("BasePart") then
		return
	end
	part.Touched:Connect(function(hit)
		local character = hit:FindFirstAncestorOfClass("Model")
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if humanoid and humanoid.Health > 0 then
			humanoid.Health = 0
		end
	end)
end)
`,
  });

  if (sys.enemies) out.push({
    name: 'Enemies', kind: 'server', source: `${HEADER('Enemies patrol between their MinX and MaxX attributes at Config.EnemySpeed studs per second.')}
local CollectionService = game:GetService("CollectionService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local TweenService = game:GetService("TweenService")
local Config = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Config"))

${onTagged}
onTagged("Enemy", function(enemy)
	if not enemy:IsA("BasePart") then
		return
	end
	local minX = enemy:GetAttribute("MinX")
	local maxX = enemy:GetAttribute("MaxX")
	if type(minX) ~= "number" or type(maxX) ~= "number" or maxX - minX < 0.5 then
		return
	end
	local function travel(x: number)
		local target = Vector3.new(x, enemy.Position.Y, enemy.Position.Z)
		local distance = (target - enemy.Position).Magnitude
		local tween = TweenService:Create(enemy, TweenInfo.new(distance / Config.EnemySpeed, Enum.EasingStyle.Linear), { Position = target })
		tween:Play()
		tween.Completed:Wait()
	end
	while enemy.Parent do
		travel(maxX)
		travel(minX)
	end
end)
`,
  });

  if (sys.goal) out.push({
    name: 'Goal', kind: 'server', source: `${HEADER('A goal sends the player to the next level; the last goal adds a win and starts the course again.')}
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Shared = ReplicatedStorage:WaitForChild("Shared")
local Config = require(Shared:WaitForChild("Config"))
local GameMessage = Shared:WaitForChild("GameMessage")

${CHARACTER_HELPERS}
${onTagged}
${findStage}
local busy: { [Player]: boolean } = {}

onTagged("Goal", function(goal)
	if not goal:IsA("BasePart") then
		return
	end
	goal.Touched:Connect(function(hit)
		local player = playerFromHit(hit)
		local stats = player and player:FindFirstChild("leaderstats")
		local level = goal:GetAttribute("Level")
		if not stats or busy[player] or type(level) ~= "number" then
			return
		end
		busy[player] = true
		task.delay(2, function()
			busy[player] = nil
		end)
		local stage = stats:FindFirstChild("Stage")
		if level < Config.LevelCount then
			local nextStage = Config.LevelStartStages[level + 1]
			if stage then
				stage.Value = math.max(stage.Value, nextStage)
			end
			local start = checkpointFor(nextStage)
			if start and player.Character then
				player.Character:PivotTo(start.CFrame + Vector3.new(0, 4, 0))
			end
			GameMessage:FireClient(player, "Level " .. (level + 1))
		else
			local wins = stats:FindFirstChild("Wins")
			if wins then
				wins.Value += 1
			end
			if stage then
				stage.Value = 0
			end
			GameMessage:FireAllClients(player.DisplayName .. " finished " .. Config.Title .. "!")
			task.wait(2)
			if player.Parent then
				player:LoadCharacter()
			end
		end
	end)
end)
`,
  });

  if (sys.jumpPads) out.push({
    name: 'JumpPads', kind: 'client', source: `${HEADER('Jump pads launch the local character (players own their character physics, so this runs on the client).')}
local CollectionService = game:GetService("CollectionService")
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Config = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("Config"))

local player = Players.LocalPlayer
local lastLaunch = 0

${onTagged}
onTagged("JumpPad", function(pad)
	if not pad:IsA("BasePart") then
		return
	end
	pad.Touched:Connect(function(hit)
		local character = player.Character
		if not character or not hit:IsDescendantOf(character) or os.clock() - lastLaunch < 0.4 then
			return
		end
		local root = character:FindFirstChild("HumanoidRootPart")
		if not root or not root:IsA("BasePart") then
			return
		end
		lastLaunch = os.clock()
		local power = pad:GetAttribute("Power")
		local velocity = root.AssemblyLinearVelocity
		root.AssemblyLinearVelocity = Vector3.new(velocity.X, if type(power) == "number" then power else Config.JumpPadPower, velocity.Z)
	end)
end)
`,
  });

  if (sys.hud) out.push({
    name: 'Hud', kind: 'client', source: `${HEADER('On-screen coins, stage and wins, and messages from the server.')}
local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local GameMessage = ReplicatedStorage:WaitForChild("Shared"):WaitForChild("GameMessage")

local player = Players.LocalPlayer
local gui = Instance.new("ScreenGui")
gui.Name = "GameHud"
gui.ResetOnSpawn = false
gui.Parent = player:WaitForChild("PlayerGui")

local stats = Instance.new("TextLabel")
stats.Name = "Stats"
stats.AnchorPoint = Vector2.new(0.5, 0)
stats.Position = UDim2.new(0.5, 0, 0, 12)
stats.Size = UDim2.new(0, 360, 0, 40)
stats.BackgroundColor3 = Color3.fromRGB(20, 20, 28)
stats.BackgroundTransparency = 0.3
stats.TextColor3 = Color3.new(1, 1, 1)
stats.Font = Enum.Font.GothamBold
stats.TextSize = 20
stats.Parent = gui
local corner = Instance.new("UICorner")
corner.CornerRadius = UDim.new(0, 10)
corner.Parent = stats

local message = Instance.new("TextLabel")
message.Name = "Message"
message.AnchorPoint = Vector2.new(0.5, 0.5)
message.Position = UDim2.new(0.5, 0, 0.3, 0)
message.Size = UDim2.new(0.8, 0, 0, 60)
message.BackgroundTransparency = 1
message.TextColor3 = Color3.fromHex(${lua(game.theme.coin)})
message.TextStrokeTransparency = 0.4
message.Font = Enum.Font.GothamBlack
message.TextScaled = true
message.Visible = false
message.Parent = gui

local leaderstats = player:WaitForChild("leaderstats")
local function value(name: string): number
	local stat = leaderstats:FindFirstChild(name)
	return if stat and stat:IsA("IntValue") then stat.Value else 0
end
local function refresh()
	stats.Text = string.format("Coins %d   ·   Stage %d   ·   Wins %d", value("Coins"), value("Stage"), value("Wins"))
end
for _, stat in leaderstats:GetChildren() do
	if stat:IsA("IntValue") then
		stat.Changed:Connect(refresh)
	end
end
leaderstats.ChildAdded:Connect(function(stat)
	if stat:IsA("IntValue") then
		stat.Changed:Connect(refresh)
	end
	refresh()
end)
refresh()

local shown = 0
GameMessage.OnClientEvent:Connect(function(text: string)
	shown += 1
	local mine = shown
	message.Text = text
	message.Visible = true
	task.delay(3, function()
		if shown == mine then
			message.Visible = false
		end
	end)
end)
`,
  });

  if (sys.sideCamera) out.push({
    name: 'SideCamera', kind: 'client', source: `${HEADER('Side-scrolling camera: looks at the character from the front of the track (+Z).')}
local Players = game:GetService("Players")
local RunService = game:GetService("RunService")

local player = Players.LocalPlayer
local DISTANCE = 52
local HEIGHT = 8

RunService:BindToRenderStep("SideCamera", Enum.RenderPriority.Camera.Value + 1, function()
	local camera = workspace.CurrentCamera
	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not camera or not root or not root:IsA("BasePart") then
		return
	end
	camera.CameraType = Enum.CameraType.Scriptable
	local focus = root.Position + Vector3.new(0, 3, 0)
	camera.CFrame = CFrame.lookAt(focus + Vector3.new(0, HEIGHT, DISTANCE), focus)
end)
`,
  });
  return out;
}

/** Generated system scripts plus the game's own enabled scripts. */
export function allScripts(game) {
  const own = game.roblox.scripts.filter((s) => s.enabled && !GENERATED_SCRIPT_NAMES.includes(s.name)).map((s) => ({ name: s.name, kind: s.kind, source: s.source, custom: true }));
  return [...systemScripts(game), ...own];
}

const scriptPath = (s) => (s.kind === 'server' ? `src/server/${s.name}.server.luau` : s.kind === 'client' ? `src/client/${s.name}.client.luau` : `src/shared/${s.name}.luau`);

/** Explicit/implicit Rojo property values for a part description. */
function rojoProps(p) {
  const props = {
    Anchored: true,
    Size: p.size,
    Position: p.position,
    Color: hexToColor3(p.color),
    Material: p.material,
  };
  if (p.transparency) props.Transparency = p.transparency;
  if (!p.canCollide) props.CanCollide = false;
  if (p.shape) props.Shape = p.shape;
  if (p.spawn) { props.Neutral = true; props.Duration = 0; }
  if (p.tags.length) props.Tags = p.tags;
  const attrs = Object.entries(p.attributes);
  if (attrs.length) props.Attributes = Object.fromEntries(attrs.map(([k, v]) => [k, { Float64: v }]));
  return props;
}

export function mapModel(game) {
  const parts = buildParts(game);
  return {
    ClassName: 'Folder',
    Children: game.levels.map((l, i) => ({
      Name: `Level${i + 1}`,
      ClassName: 'Folder',
      Children: parts.filter((p) => p.level === i).map((p) => ({ Name: p.name, ClassName: p.className, Properties: rojoProps(p) })),
    })),
  };
}

export function projectJson(game, name) {
  const P = game.physics;
  return {
    name: (game.title || name || 'Game').replace(/[^\w\- ]+/g, '').trim() || 'Game',
    tree: {
      $className: 'DataModel',
      ReplicatedStorage: { Shared: { $path: 'src/shared' } },
      ServerScriptService: { Server: { $path: 'src/server' } },
      StarterPlayer: {
        $properties: { CharacterWalkSpeed: P.walkSpeed, CharacterJumpPower: P.jumpPower, CharacterUseJumpPower: true },
        StarterPlayerScripts: { Client: { $path: 'src/client' } },
      },
      Players: { $properties: { RespawnTime: game.roblox.respawnTime } },
      Workspace: {
        $properties: { Gravity: P.gravity, FilteringEnabled: true },
        Map: { $path: 'src/map/Map.model.json' },
      },
      Lighting: { $properties: { Ambient: [0.27, 0.27, 0.3], Brightness: 2, GlobalShadows: true, Outlines: false } },
      SoundService: { $properties: { RespectFilteringEnabled: true } },
    },
  };
}

/** Files of the Rojo project: [{ name, data }]. */
export function rojoFiles(game, { name, readme = '' } = {}) {
  const files = [
    { name: 'default.project.json', data: `${JSON.stringify(projectJson(game, name), null, 2)}\n` },
    { name: 'src/map/Map.model.json', data: `${JSON.stringify(mapModel(game), null, 1)}\n` },
    { name: 'src/shared/GameMessage.model.json', data: `${JSON.stringify({ ClassName: 'RemoteEvent' }, null, 2)}\n` },
  ];
  for (const s of allScripts(game)) files.push({ name: scriptPath(s), data: s.source.endsWith('\n') ? s.source : `${s.source}\n` });
  // Empty folders still need to exist for Rojo's $path.
  for (const dir of ['src/server', 'src/client', 'src/shared']) if (!files.some((f) => f.name.startsWith(`${dir}/`))) files.push({ name: `${dir}/.gitkeep`, data: '' });
  if (readme) files.push({ name: 'README.md', data: readme });
  return files;
}

// ---------- .rbxlx (Roblox XML place) ----------

const xmlEsc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cdata = (s) => `<![CDATA[${String(s).replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
const MATERIAL_IDS = { Plastic: 256, SmoothPlastic: 272, Neon: 288, Wood: 512, WoodPlanks: 528, Marble: 784, Slate: 800, Concrete: 816, Granite: 832, Brick: 848, Pebble: 864, Cobblestone: 880, CorrodedMetal: 1040, DiamondPlate: 1056, Foil: 1072, Metal: 1088, Grass: 1280, Sand: 1296, Fabric: 1312, Ice: 1536, Glass: 1568 };
const SHAPE_IDS = { Ball: 0, Block: 1, Cylinder: 2 };

function attributesBlob(attrs) {
  // Roblox binary attribute format: u32 count, then per entry: u32 name length, name, u8 type, value. Type 0x06 = double.
  const entries = Object.entries(attrs).sort(([a], [b]) => (a < b ? -1 : 1));
  const parts = [];
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  parts.push(u32(entries.length));
  for (const [k, v] of entries) {
    const name = Buffer.from(k, 'utf8');
    const val = Buffer.alloc(8); val.writeDoubleLE(v);
    parts.push(u32(name.length), name, Buffer.from([0x06]), val);
  }
  return Buffer.concat(parts).toString('base64');
}

/**
 * An .rbxlx place file with the same services, settings, map and scripts as the Rojo project.
 * Server scripts are Script, client scripts LocalScript (legacy run context), modules ModuleScript.
 * Uses Node's Buffer for attributes and tags, so it is built on the server.
 */
export function placeXml(game, { name } = {}) {
  let ref = 0;
  const nextRef = () => String(ref++);
  const P = game.physics;
  const prop = {
    bool: (n, v) => `<bool name="${n}">${v ? 'true' : 'false'}</bool>`,
    float: (n, v) => `<float name="${n}">${v}</float>`,
    double: (n, v) => `<double name="${n}">${v}</double>`,
    int: (n, v) => `<int name="${n}">${v}</int>`,
    token: (n, v) => `<token name="${n}">${v}</token>`,
    string: (n, v) => `<string name="${n}">${xmlEsc(v)}</string>`,
    src: (n, v) => `<string name="${n}">${cdata(v)}</string>`,
    color3: (n, [r, g, b]) => `<Color3 name="${n}"><R>${r}</R><G>${g}</G><B>${b}</B></Color3>`,
    v3: (n, [x, y, z]) => `<Vector3 name="${n}"><X>${x}</X><Y>${y}</Y><Z>${z}</Z></Vector3>`,
    color: (n, hex) => `<Color3uint8 name="${n}">${parseInt(hex.slice(1), 16)}</Color3uint8>`,
    binary: (n, b64) => `<BinaryString name="${n}">${b64}</BinaryString>`,
  };
  const item = (cls, name, props, children = []) => `<Item class="${cls}" referent="${nextRef()}"><Properties>${prop.string('Name', name)}${props.join('')}</Properties>${children.join('')}</Item>`;
  const parts = buildParts(game);
  const partItem = (p) => {
    const props = [
      prop.bool('Anchored', true), prop.v3('size', p.size), prop.v3('Position', p.position), prop.color('Color3uint8', p.color),
      prop.token('Material', MATERIAL_IDS[p.material] ?? 256),
    ];
    if (p.transparency) props.push(prop.float('Transparency', p.transparency));
    if (!p.canCollide) props.push(prop.bool('CanCollide', false));
    if (p.shape) props.push(prop.token('shape', SHAPE_IDS[p.shape]));
    if (p.spawn) props.push(prop.bool('Neutral', true), prop.int('Duration', 0));
    if (p.tags.length) props.push(prop.binary('Tags', Buffer.from(p.tags.join('\0'), 'utf8').toString('base64')));
    if (Object.keys(p.attributes).length) props.push(prop.binary('AttributesSerialize', attributesBlob(p.attributes)));
    return item(p.className, p.name, props);
  };
  const scripts = allScripts(game);
  const scriptItem = (s) => item(s.kind === 'server' ? 'Script' : s.kind === 'client' ? 'LocalScript' : 'ModuleScript', s.name, [...(s.kind === 'server' ? [prop.token('RunContext', 0)] : []), prop.src('Source', s.source.endsWith('\n') ? s.source : `${s.source}\n`)]);
  const ofKind = (k) => scripts.filter((s) => s.kind === k).map(scriptItem);
  const body = [
    item('Workspace', 'Workspace', [prop.float('Gravity', P.gravity), prop.bool('FilteringEnabled', true)], [
      item('Folder', 'Map', [], game.levels.map((l, i) => item('Folder', `Level${i + 1}`, [], parts.filter((p) => p.level === i).map(partItem)))),
    ]),
    item('Players', 'Players', [prop.float('RespawnTime', game.roblox.respawnTime)]),
    item('Lighting', 'Lighting', [prop.color3('Ambient', [0.27, 0.27, 0.3]), prop.float('Brightness', 2), prop.bool('GlobalShadows', true), prop.bool('Outlines', false)]),
    item('ReplicatedStorage', 'ReplicatedStorage', [], [item('Folder', 'Shared', [], [...ofKind('module'), item('RemoteEvent', 'GameMessage', [])])]),
    item('ServerScriptService', 'ServerScriptService', [], [item('Folder', 'Server', [], ofKind('server'))]),
    item('StarterPlayer', 'StarterPlayer', [prop.float('CharacterWalkSpeed', P.walkSpeed), prop.float('CharacterJumpPower', P.jumpPower), prop.bool('CharacterUseJumpPower', true)], [
      item('StarterPlayerScripts', 'StarterPlayerScripts', [], [item('Folder', 'Client', [], ofKind('client'))]),
    ]),
    item('SoundService', 'SoundService', [prop.bool('RespectFilteringEnabled', true)]),
  ];
  return `<roblox version="4">${body.join('')}</roblox>\n`;
}
