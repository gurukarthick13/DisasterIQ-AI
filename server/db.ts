import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'disasteriq.db');
export const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS response_teams (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      unit_type TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Available', 'Deployed', 'Standby', 'Offline')),
      personnel_count INTEGER NOT NULL DEFAULT 1,
      base_location TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      contact_phone TEXT NOT NULL,
      contact_radio TEXT NOT NULL,
      lead_officer TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      disaster_type TEXT NOT NULL CHECK(disaster_type IN ('Flood', 'Wildfire', 'Earthquake', 'Landslide', 'Storm', 'Infrastructure', 'Hazmat')),
      severity TEXT NOT NULL CHECK(severity IN ('Critical', 'High', 'Moderate', 'Low')),
      status TEXT NOT NULL CHECK(status IN ('Active', 'Responding', 'Contained', 'Resolved')),
      location_name TEXT NOT NULL,
      region TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      affected_radius_m INTEGER NOT NULL DEFAULT 500,
      description TEXT NOT NULL,
      assigned_team_id TEXT REFERENCES response_teams(id) ON DELETE SET NULL,
      reported_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      ai_summary TEXT
    );

    CREATE TABLE IF NOT EXISTS incident_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      notes TEXT NOT NULL,
      actor TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rescue_operations (
      id TEXT PRIMARY KEY,
      incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
      team_id TEXT REFERENCES response_teams(id) ON DELETE SET NULL,
      operation_name TEXT NOT NULL,
      priority TEXT NOT NULL CHECK(priority IN ('Critical', 'High', 'Routine')),
      status TEXT NOT NULL CHECK(status IN ('Pending', 'In Progress', 'Completed', 'Aborted')),
      assigned_resources TEXT NOT NULL,
      notes TEXT NOT NULL,
      started_at TEXT NOT NULL,
      completed_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS resources (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity_total INTEGER NOT NULL,
      quantity_allocated INTEGER NOT NULL DEFAULT 0,
      unit TEXT NOT NULL,
      depot_location TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Adequate', 'Low Stock', 'Depleted')),
      updated_at TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      facility_type TEXT NOT NULL CHECK(facility_type IN ('Hospital', 'Emergency Shelter', 'Fire Station', 'Command Depot')),
      address TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      capacity INTEGER NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Operational', 'Limited', 'Full')),
      contact_phone TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS image_assessments (
      id TEXT PRIMARY KEY,
      incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
      image_filename TEXT NOT NULL,
      image_url TEXT NOT NULL,
      source_type TEXT NOT NULL CHECK(source_type IN ('Upload', 'Demo Sample')),
      analysis_mode TEXT NOT NULL CHECK(analysis_mode IN ('Live Gemini AI', 'Demo Simulation')),
      detected_disaster_type TEXT NOT NULL,
      severity_estimate TEXT NOT NULL CHECK(severity_estimate IN ('Critical', 'High', 'Moderate', 'Low')),
      severity_rationale TEXT NOT NULL,
      structural_damage_summary TEXT NOT NULL,
      infrastructure_impact TEXT NOT NULL,
      recommended_actions TEXT NOT NULL,
      confidence_note TEXT NOT NULL,
      raw_observations TEXT NOT NULL,
      ground_truth_verified INTEGER NOT NULL DEFAULT 0,
      verified_notes TEXT,
      created_at TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS incident_candidates (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      disaster_type TEXT NOT NULL CHECK(disaster_type IN ('Flood', 'Wildfire', 'Earthquake', 'Landslide', 'Storm', 'Infrastructure', 'Hazmat')),
      severity TEXT NOT NULL CHECK(severity IN ('Critical', 'High', 'Moderate', 'Low')),
      location_name TEXT NOT NULL,
      region TEXT NOT NULL,
      latitude REAL NOT NULL,
      longitude REAL NOT NULL,
      affected_radius_m INTEGER NOT NULL DEFAULT 1000,
      area_sq_km REAL NOT NULL DEFAULT 1.2,
      source_name TEXT NOT NULL,
      acquisition_date TEXT NOT NULL,
      cloud_cover_pct REAL,
      evidence_summary TEXT NOT NULL,
      ai_explanation TEXT NOT NULL,
      detected_buildings_count INTEGER NOT NULL DEFAULT 0,
      affected_roads_count INTEGER NOT NULL DEFAULT 0,
      rescue_priority_level TEXT NOT NULL CHECK(rescue_priority_level IN ('Critical', 'High', 'Moderate', 'Low')),
      human_detection_status TEXT NOT NULL CHECK(human_detection_status IN ('Confirmed visual detection', 'Possible detection', 'Insufficient image resolution', 'Not verified')),
      verification_status TEXT NOT NULL CHECK(verification_status IN ('Pending Verification', 'Approved', 'Dismissed')),
      approved_incident_id TEXT REFERENCES incidents(id) ON DELETE SET NULL,
      detections TEXT NOT NULL,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
  `);

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM incidents').get() as { cnt: number };
  if (countRow.cnt === 0) {
    seedDemoData();
    return;
  }

  const candCount = db.prepare('SELECT COUNT(*) as cnt FROM incident_candidates').get() as { cnt: number };
  if (candCount.cnt === 0) {
    seedDemoCandidates();
  }
}

export function seedDemoCandidates(): void {
  const insertCandidate = db.prepare(`
    INSERT INTO incident_candidates (
      id, title, disaster_type, severity, location_name, region, latitude, longitude,
      affected_radius_m, area_sq_km, source_name, acquisition_date, cloud_cover_pct,
      evidence_summary, ai_explanation, detected_buildings_count, affected_roads_count,
      rescue_priority_level, human_detection_status, verification_status, approved_incident_id,
      detections, is_demo, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const candidates = [
    [
      'CAND-2026-001',
      'Duwamish Lowland Floodwater Expansion (SAR + UAV)',
      'Flood',
      'Critical',
      'South Park Riverside Residential Block',
      'South Metro',
      47.5295,
      -122.3235,
      1400,
      2.85,
      'DEMO Sentinel-1 SAR + UAV Aerial Survey',
      '2026-11-30',
      0,
      'SAR backscatter drop across 2.85 sq km river terrace paired with high-resolution UAV survey showing surrounded houses and three persons on a flat rooftop.',
      'All-weather radar change detection indicates standing floodwater covering primary arterial roads (14th Ave S & Cloverdale St). Follow-up UAV pass provides confirmed visual detection of stranded occupants on a flat roof requiring boat/air extraction.',
      26,
      4,
      'Critical',
      'Confirmed visual detection',
      'Pending Verification',
      null,
      JSON.stringify([
        {
          id: 'DET-01',
          category: 'Flood Extent',
          label: 'South Park Flood Inundation Zone (2.85 sq km)',
          latitude: 47.5295,
          longitude: -122.3235,
          verification_status: 'Confirmed visual detection',
          confidence: null,
          source: 'DEMO Sentinel-1 SAR',
          timestamp: '2026-11-30T14:15:00Z',
          notes: 'Radar water-mask expansion relative to baseline.',
          polygon: [
            [47.5345, -122.3325],
            [47.5355, -122.3165],
            [47.5245, -122.3145],
            [47.5235, -122.3305],
          ],
        },
        {
          id: 'DET-02',
          category: 'Person / Rooftop',
          label: 'Rooftop Occupants (UAV High-Res)',
          latitude: 47.5302,
          longitude: -122.3228,
          verification_status: 'Confirmed visual detection',
          confidence: null,
          source: 'DEMO UAV Aerial Survey',
          timestamp: '2026-11-30T14:25:00Z',
          notes: 'Three unidentifiable individuals observed on flat commercial roof surrounded by floodwater.',
        },
        {
          id: 'DET-03',
          category: 'Affected Road',
          label: '14th Ave S Arterial (Submerged / Blocked)',
          latitude: 47.5288,
          longitude: -122.3232,
          verification_status: 'Confirmed visual detection',
          confidence: null,
          source: 'DEMO UAV Aerial Survey',
          timestamp: '2026-11-30T14:25:00Z',
          notes: 'Roadway surface covered by floodwater; impassable to standard vehicles.',
          polyline: [
            [47.5335, -122.3236],
            [47.5248, -122.3232],
          ],
        },
        {
          id: 'DET-04',
          category: 'Accessible Road',
          label: 'SR-99 Elevated Bypass (Clear)',
          latitude: 47.5315,
          longitude: -122.3292,
          verification_status: 'Possible detection',
          confidence: null,
          source: 'DEMO Sentinel-2 Optical',
          timestamp: '2026-11-30T14:10:00Z',
          notes: 'Elevated deck appears above flood line; verify DOT closure status before routing.',
          polyline: [
            [47.5365, -122.3315],
            [47.5235, -122.3282],
          ],
        },
        {
          id: 'DET-05',
          category: 'Rescue Priority',
          label: 'Priority 1 Extraction — Isolated Block 14',
          latitude: 47.5302,
          longitude: -122.3228,
          verification_status: 'Confirmed visual detection',
          confidence: null,
          source: 'DEMO UAV + SAR Fusion',
          timestamp: '2026-11-30T14:25:00Z',
          notes: 'Direct access blocked on all adjacent streets; deploy swiftwater craft.',
        },
      ]),
      '2026-11-30T14:25:00Z',
    ],
    [
      'CAND-2026-002',
      'Tiger Mountain Thermal & Smoke Plume Anomaly',
      'Wildfire',
      'Critical',
      'High Point Ridge & SR-18 Corridor',
      'East Foothills',
      47.5150,
      -121.9760,
      2200,
      4.40,
      'DEMO Sentinel-2 SWIR/Optical + NASA VIIRS',
      '2026-11-30',
      8.5,
      'Short-wave infrared thermal hotspot cluster and dense convective smoke plume advancing toward 18 hillside structures.',
      'Satellite resolution cannot detect individual people; high-priority UAV thermal overflight recommended along High Point Way.',
      18,
      2,
      'High',
      'Insufficient image resolution',
      'Pending Verification',
      null,
      JSON.stringify([
        {
          id: 'DET-06',
          category: 'Flood Extent',
          label: 'Active Burn & Smoke Perimeter (4.40 sq km)',
          latitude: 47.515,
          longitude: -121.976,
          verification_status: 'Confirmed visual detection',
          confidence: null,
          source: 'DEMO Sentinel-2 Optical',
          timestamp: '2026-11-30T15:00:00Z',
          notes: 'Active burn scar and convective smoke plume.',
          polygon: [
            [47.522, -121.988],
            [47.521, -121.962],
            [47.507, -121.964],
            [47.509, -121.987],
          ],
        },
        {
          id: 'DET-07',
          category: 'Isolated Settlement',
          label: 'Upper Ridge Residential Cluster (18 homes)',
          latitude: 47.5185,
          longitude: -121.9795,
          verification_status: 'Possible detection',
          confidence: null,
          source: 'DEMO Sentinel-2 Optical',
          timestamp: '2026-11-30T15:00:00Z',
          notes: 'Single-egress mountain road threatened by advancing fire perimeter.',
        },
      ]),
      '2026-11-30T15:02:00Z',
    ],
    [
      'CAND-2026-003',
      'Pioneer Square Roofline & Pavement Structural Anomaly',
      'Earthquake',
      'High',
      'Occidental Ave S & S Jackson St',
      'Central District',
      47.5998,
      -122.3324,
      650,
      0.72,
      'DEMO Esri Optical + UAV Inspection',
      '2026-11-29',
      0,
      'Post-tremor high-resolution aerial inspection detected debris aprons along 3 unreinforced masonry facades and roadway fissure.',
      'Debris footprints adjacent to buildings require street closure and structural engineering triage. Already promoted to verified incident INC-2026-003.',
      9,
      2,
      'High',
      'Not verified',
      'Approved',
      'INC-2026-003',
      JSON.stringify([
        {
          id: 'DET-08',
          category: 'Damaged Building',
          label: 'Masonry Facade Debris Apron (3 structures)',
          latitude: 47.5998,
          longitude: -122.3324,
          verification_status: 'Confirmed visual detection',
          confidence: null,
          source: 'DEMO UAV Inspection',
          timestamp: '2026-11-29T09:30:00Z',
          notes: 'Spalled brick and cracked parapet visible on corner building.',
        },
        {
          id: 'DET-09',
          category: 'Affected Road',
          label: 'S Jackson St Fissure Zone',
          latitude: 47.5992,
          longitude: -122.3318,
          verification_status: 'Confirmed visual detection',
          confidence: null,
          source: 'DEMO UAV Inspection',
          timestamp: '2026-11-29T09:30:00Z',
          notes: 'Longitudinal asphalt fracture; block emergency apparatus weight.',
          polyline: [
            [47.5993, -122.3342],
            [47.5992, -122.3296],
          ],
        },
      ]),
      '2026-11-29T09:30:00Z',
    ],
    [
      'CAND-2026-004',
      'Green River Valley Runoff Ponding Watch',
      'Flood',
      'Moderate',
      'Kent Valley Agricultural Basin',
      'South Metro',
      47.4185,
      -122.2485,
      1100,
      1.65,
      'DEMO Sentinel-1 SAR',
      '2026-11-30',
      0,
      'Minor radar water-surface expansion in low-lying retention fields north of Kent Depot; no residential roof inundation observed.',
      'Satellite imagery lacks resolution to verify individual pedestrians; fields appear mostly agricultural with access roads intact.',
      4,
      1,
      'Moderate',
      'Insufficient image resolution',
      'Pending Verification',
      null,
      JSON.stringify([
        {
          id: 'DET-10',
          category: 'Flood Extent',
          label: 'Retention Basin Ponding (1.65 sq km)',
          latitude: 47.4185,
          longitude: -122.2485,
          verification_status: 'Possible detection',
          confidence: null,
          source: 'DEMO Sentinel-1 SAR',
          timestamp: '2026-11-30T11:20:00Z',
          notes: 'Radar anomaly in low-elevation agricultural parcels.',
          polygon: [
            [47.4225, -122.255],
            [47.4225, -122.241],
            [47.4145, -122.241],
            [47.4145, -122.255],
          ],
        },
      ]),
      '2026-11-30T11:25:00Z',
    ],
  ];

  for (const c of candidates) insertCandidate.run(...c);
}

export function seedDemoData(): void {
  const clearAndSeed = db.transaction(() => {
    db.prepare('DELETE FROM incident_candidates').run();
    db.prepare('DELETE FROM incident_history').run();
    db.prepare('DELETE FROM image_assessments').run();
    db.prepare('DELETE FROM rescue_operations').run();
    db.prepare('DELETE FROM incidents').run();
    db.prepare('DELETE FROM response_teams').run();
    db.prepare('DELETE FROM resources').run();
    db.prepare('DELETE FROM facilities').run();

    const insertTeam = db.prepare(`
      INSERT INTO response_teams (id, name, unit_type, status, personnel_count, base_location, latitude, longitude, contact_phone, contact_radio, lead_officer, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const teams = [
      ['TEAM-01', 'Alpha Swiftwater Rescue', 'Search & Rescue', 'Deployed', 14, 'Duwamish Waterway Station', 47.5512, -122.3344, '+1 (206) 555-0141', 'CH-14 ALPHA', 'Cmdr. Elena Vance'],
      ['TEAM-02', 'Bravo Wildfire Strike Unit', 'Fire & Hazmat', 'Deployed', 18, 'Issaquah Foothills Base', 47.5301, -122.0326, '+1 (206) 555-0142', 'CH-07 BRAVO', 'Capt. Marcus Thorne'],
      ['TEAM-03', 'Charlie Structural Assessment', 'Structural Engineering', 'Deployed', 9, 'Pioneer Square Staging', 47.6015, -122.3340, '+1 (206) 555-0143', 'CH-22 CHARLIE', 'Eng. Priya Nair'],
      ['TEAM-04', 'Delta Mobile Triage Team', 'Medical Triage', 'Available', 12, 'First Hill Medical Hub', 47.6042, -122.3238, '+1 (206) 555-0144', 'CH-03 DELTA', 'Dr. Samuel Okafor'],
      ['TEAM-05', 'Echo Heavy Logistics Convoy', 'Logistics & Relief', 'Standby', 16, 'Kent Valley Supply Depot', 47.3809, -122.2348, '+1 (206) 555-0145', 'CH-19 ECHO', 'Lt. Hannah Reyes'],
      ['TEAM-06', 'Foxtrot Hazmat Containment', 'Fire & Hazmat', 'Available', 10, 'Port Terminal 18', 47.5819, -122.3522, '+1 (206) 555-0146', 'CH-11 FOXTROT', 'Chief David Kim'],
    ];
    for (const t of teams) insertTeam.run(...t);

    const insertIncident = db.prepare(`
      INSERT INTO incidents (id, title, disaster_type, severity, status, location_name, region, latitude, longitude, affected_radius_m, description, assigned_team_id, reported_at, updated_at, is_demo, ai_summary)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    const incidents = [
      [
        'INC-2026-001',
        'Duwamish River Basin Flash Flooding',
        'Flood',
        'Critical',
        'Responding',
        'South Park Industrial & Residential Corridor',
        'South Metro',
        47.5295,
        -122.3235,
        1400,
        'Rapid storm surge combined with high tide has breached low embankments along 14th Ave S, submerging ground-floor storefronts and blocking primary arterial access.',
        'TEAM-01',
        '2026-11-30T14:20:00Z',
        '2026-11-30T18:10:00Z',
        'DEMO SUMMARY: Critical urban flood event impacting arterial roads and commercial ground floors. Swiftwater rescue unit deployed; power isolation and sandbag perimeter expansion recommended.'
      ],
      [
        'INC-2026-002',
        'Tiger Mountain Ridge Brush Wildfire',
        'Wildfire',
        'Critical',
        'Active',
        'High Point Timberline & Highway 18 Slope',
        'East Foothills',
        47.5150,
        -121.9760,
        2200,
        'Wind-driven brush fire advancing uphill toward utility transmission towers and 24 hillside residences. Dense smoke plume degrading visibility along SR-18.',
        'TEAM-02',
        '2026-11-30T15:05:00Z',
        '2026-11-30T19:00:00Z',
        'DEMO SUMMARY: High-spread wildfire threatening overhead transmission infrastructure and residential structures. Establish eastern firebreak and prepare precautionary evacuation.'
      ],
      [
        'INC-2026-003',
        'Pioneer Square Masonry & Roadway Fracture',
        'Earthquake',
        'High',
        'Responding',
        'Occidental Ave S & S Jackson St',
        'Central District',
        47.5998,
        -122.3324,
        650,
        'Localized M4.8 shallow tremor triggered facade cracking on three unreinforced masonry structures and a 40-meter asphalt fissure across S Jackson St.',
        'TEAM-03',
        '2026-11-29T09:15:00Z',
        '2026-11-30T12:30:00Z',
        null
      ],
      [
        'INC-2026-004',
        'Magnolia Bluff Coastal Landslide',
        'Landslide',
        'High',
        'Contained',
        'Perkins Lane W Coastal Slope',
        'West Peninsula',
        47.6388,
        -122.4045,
        500,
        'Saturated hillside soils gave way following 48 hours of heavy rainfall, depositing mud and timber debris across two residential driveways. No casualties reported.',
        'TEAM-03',
        '2026-11-28T17:45:00Z',
        '2026-11-29T20:15:00Z',
        null
      ],
      [
        'INC-2026-005',
        'Ballard Locks Substation Outage & Windfall',
        'Storm',
        'Moderate',
        'Responding',
        'NW Market St & 30th Ave NW',
        'North Corridor',
        47.6656,
        -122.3965,
        900,
        '65 mph coastal gusts downed mature conifers onto overhead distribution feeders, causing localized blackout affecting 3,200 meters and traffic signal failure.',
        'TEAM-05',
        '2026-11-28T11:30:00Z',
        '2026-11-29T16:00:00Z',
        null
      ],
      [
        'INC-2026-006',
        'Port Terminal 18 Chemical Drum Spill',
        'Hazmat',
        'High',
        'Contained',
        'Harbor Island Berth 4',
        'South Metro',
        47.5795,
        -122.3532,
        450,
        'Forklift collision ruptured two sealed industrial solvent containers inside bonded cargo bay. Spill containment berms deployed; air monitoring ongoing.',
        'TEAM-06',
        '2026-11-27T08:10:00Z',
        '2026-11-28T14:40:00Z',
        null
      ],
      [
        'INC-2026-007',
        'I-90 Floating Bridge Expansion Joint Failure',
        'Infrastructure',
        'Moderate',
        'Resolved',
        'Mercer Island West Approach',
        'East Foothills',
        47.5892,
        -122.2485,
        400,
        'Damaged steel expansion plate created westbound lane hazard. Emergency DOT crews completed temporary steel plating and reopened lanes.',
        'TEAM-05',
        '2026-11-25T06:40:00Z',
        '2026-11-26T18:00:00Z',
        null
      ],
      [
        'INC-2026-008',
        'Green River Levee Seepage Inspection',
        'Flood',
        'Low',
        'Resolved',
        'Tukwila Riverbend Sector B',
        'South Metro',
        47.4682,
        -122.2564,
        350,
        'Preventive sandbagging and piezometer verification completed after minor crest seepage detected during peak runoff.',
        'TEAM-01',
        '2026-11-24T13:00:00Z',
        '2026-11-25T10:20:00Z',
        null
      ],
    ];
    for (const inc of incidents) insertIncident.run(...inc);

    const insertHistory = db.prepare(`
      INSERT INTO incident_history (incident_id, action, notes, actor, created_at)
      VALUES (?, ?, ?, ?, ?)
    `);

    const historyRows = [
      ['INC-2026-001', 'Incident Registered', 'Initial 911 dispatch and flood gauge threshold alert received.', 'Operations Desk', '2026-11-30T14:20:00Z'],
      ['INC-2026-001', 'Team Dispatched', 'Assigned Alpha Swiftwater Rescue with 2 inflatable boats.', 'Watch Commander', '2026-11-30T14:32:00Z'],
      ['INC-2026-002', 'Incident Registered', 'Thermal satellite and lookout tower confirmed brush ignition.', 'Forestry Dispatch', '2026-11-30T15:05:00Z'],
      ['INC-2026-003', 'Structural Inspection', 'Charlie Structural Assessment established exclusion perimeter around damaged masonry.', 'Eng. Priya Nair', '2026-11-29T10:15:00Z'],
      ['INC-2026-004', 'Status Updated', 'Slope stabilized with temporary drainage diversion; marked Contained.', 'Operations Desk', '2026-11-29T20:15:00Z'],
      ['INC-2026-007', 'Incident Resolved', 'Structural steel plate bolted and traffic cleared.', 'WSDOT Liaison', '2026-11-26T18:00:00Z'],
    ];
    for (const h of historyRows) insertHistory.run(...h);

    const insertOp = db.prepare(`
      INSERT INTO rescue_operations (id, incident_id, team_id, operation_name, priority, status, assigned_resources, notes, started_at, completed_at, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const ops = [
      ['OPS-2026-001', 'INC-2026-001', 'TEAM-01', 'South Park Door-to-Door Evacuation', 'Critical', 'In Progress', '2x Swiftwater Boats, 40x Life Vests, Portable Pumps', 'Evacuating elderly residents from 12th–16th Ave low-lying blocks.', '2026-11-30T14:35:00Z', null],
      ['OPS-2026-002', 'INC-2026-002', 'TEAM-02', 'East Ridge Containment Line & Structure Protection', 'Critical', 'In Progress', '3x Brush Engines, Retardant Drop Coordination', 'Protecting upper transmission corridor and staging evacuation buses.', '2026-11-30T15:20:00Z', null],
      ['OPS-2026-003', 'INC-2026-003', 'TEAM-03', 'Pioneer Square Facade Shoring & Utility Shutoff', 'High', 'In Progress', 'Hydraulic Shoring Kit, Gas Leak Detectors', 'Red-tagging compromised unreinforced brick structures.', '2026-11-29T09:50:00Z', null],
      ['OPS-2026-004', 'INC-2026-005', 'TEAM-05', 'Ballard Backup Generator Deployment', 'High', 'Pending', '4x 50kW Diesel Generators, Traffic Cones', 'Awaiting utility clearance before energizing community shelter.', '2026-11-30T17:00:00Z', null],
      ['OPS-2026-005', 'INC-2026-006', 'TEAM-06', 'Berth 4 Solvent Neutralization & Drum Overpack', 'High', 'Completed', 'Hazmat Level-A Suits, Absorbent Booms', 'All ruptured material transferred to recovery drums; air clear.', '2026-11-27T08:30:00Z', '2026-11-28T13:15:00Z'],
      ['OPS-2026-006', 'INC-2026-008', 'TEAM-01', 'Green River Sandbag Crest Reinforcement', 'Routine', 'Completed', '1,200x Sandbags, Piezometer Kit', 'Crest seepage halted after 6-hour reinforcement.', '2026-11-24T13:30:00Z', '2026-11-25T09:45:00Z'],
    ];
    for (const op of ops) insertOp.run(...op);

    const insertResource = db.prepare(`
      INSERT INTO resources (id, name, category, quantity_total, quantity_allocated, unit, depot_location, status, updated_at, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const resources = [
      ['RES-001', 'Trauma & First Aid Field Kits', 'Medical', 180, 145, 'kits', 'First Hill Medical Hub', 'Low Stock', '2026-11-30T16:00:00Z'],
      ['RES-002', 'Potable Emergency Water Cases', 'Water & Food', 2400, 920, 'cases', 'Kent Valley Supply Depot', 'Adequate', '2026-11-30T15:00:00Z'],
      ['RES-003', 'Portable 50kW Diesel Generators', 'Power & Comms', 16, 13, 'units', 'Kent Valley Supply Depot', 'Low Stock', '2026-11-30T17:10:00Z'],
      ['RES-004', 'All-Weather Modular Shelter Cots', 'Shelter', 650, 210, 'cots', 'Central Civic Armory', 'Adequate', '2026-11-29T18:00:00Z'],
      ['RES-005', 'Inflatable Swiftwater Rescue Boats', 'Vehicles', 10, 7, 'vessels', 'Duwamish Waterway Station', 'Adequate', '2026-11-30T14:40:00Z'],
      ['RES-006', 'Hydraulic Structural Shoring Kits', 'Heavy Equipment', 12, 12, 'kits', 'Pioneer Square Staging', 'Depleted', '2026-11-30T11:20:00Z'],
      ['RES-007', 'VHF/UHF Tactical Repeaters', 'Power & Comms', 24, 9, 'units', 'Port Terminal 18', 'Adequate', '2026-11-28T12:00:00Z'],
      ['RES-008', 'MRE Emergency Ration Packs', 'Water & Food', 4000, 1150, 'packs', 'Kent Valley Supply Depot', 'Adequate', '2026-11-30T10:00:00Z'],
    ];
    for (const r of resources) insertResource.run(...r);

    const insertFacility = db.prepare(`
      INSERT INTO facilities (id, name, facility_type, address, latitude, longitude, capacity, status, contact_phone, is_demo)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const facilities = [
      ['FAC-01', 'Harborview Regional Trauma Center', 'Hospital', '325 9th Ave, Seattle, WA', 47.6041, -122.3242, 420, 'Operational', '+1 (206) 555-0911'],
      ['FAC-02', 'Seattle Center Emergency Shelter', 'Emergency Shelter', '305 Harrison St, Seattle, WA', 47.6215, -122.3509, 850, 'Operational', '+1 (206) 555-0820'],
      ['FAC-03', 'Kent Valley Logistics Command Depot', 'Command Depot', '21400 84th Ave S, Kent, WA', 47.4102, -122.2289, 120, 'Operational', '+1 (206) 555-0710'],
      ['FAC-04', 'Eastside Fire & Rescue Station 72', 'Fire Station', '175 Newport Way NW, Issaquah, WA', 47.5318, -122.0378, 45, 'Limited', '+1 (425) 555-0640'],
      ['FAC-05', 'South Park Community Relief Hall', 'Emergency Shelter', '8319 8th Ave S, Seattle, WA', 47.5284, -122.3228, 300, 'Limited', '+1 (206) 555-0512'],
      ['FAC-06', 'Overlake Medical Emergency Annex', 'Hospital', '1035 116th Ave NE, Bellevue, WA', 47.6194, -122.1852, 290, 'Operational', '+1 (425) 555-0915'],
    ];
    for (const f of facilities) insertFacility.run(...f);

    const insertAssessment = db.prepare(`
      INSERT INTO image_assessments (
        id, incident_id, image_filename, image_url, source_type, analysis_mode,
        detected_disaster_type, severity_estimate, severity_rationale,
        structural_damage_summary, infrastructure_impact, recommended_actions,
        confidence_note, raw_observations, ground_truth_verified, verified_notes, created_at, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);

    const demoAssessments = [
      [
        'ASM-2026-001',
        'INC-2026-001',
        'sample_flood_damage_1796103907306.jpg',
        '/src/assets/images/sample_flood_damage_1796103907306.jpg',
        'Demo Sample',
        'Demo Simulation',
        'Flood',
        'Critical',
        'Standing brown floodwater covers the full street width and reaches ground-floor thresholds, immobilizing passenger vehicles and requiring inflatable boat rescue.',
        'Lower-story commercial storefronts show water intrusion at entrance sandbag lines; upper brick masonry appears intact.',
        'Roadway completely impassable to standard vehicles; bus shelter submerged at base; localized utility hazards likely.',
        JSON.stringify([
          'Maintain swiftwater boat evacuation for ground-level occupants.',
          'Coordinate electrical utility isolation for submerged commercial blocks.',
          'Restrict civilian vehicle entry at perimeter intersections.'
        ]),
        'DEMO DATA: Pre-seeded illustrative assessment. Upload a custom photo or run live Gemini analysis for real-time multimodal interpretation.',
        'Visible inflatable rescue craft with responders in high-visibility gear, multiple partially submerged sedans, sandbags stacked outside bakery storefront, turbid floodwaters spanning residential/commercial row.',
        1,
        'Confirmed by Alpha Swiftwater Rescue field team on scene (Demo Ground Truth).',
        '2026-11-30T14:45:00Z'
      ],
      [
        'ASM-2026-002',
        'INC-2026-002',
        'sample_wildfire_smoke_1796103908153.jpg',
        '/src/assets/images/sample_wildfire_smoke_1796103908153.jpg',
        'Demo Sample',
        'Demo Simulation',
        'Wildfire',
        'Critical',
        'Active flame front advancing across dry brush terrain immediately adjacent to single-family homes, wooden utility poles, and an active fire engine staging road.',
        'Hillside residential structures remain standing in frame, though exposed to radiant heat and heavy ember cast.',
        'Overhead power lines cross directly above active fire line; single dirt/paved access road shared by emergency apparatus.',
        JSON.stringify([
          'Prioritize structure protection water curtains on hillside residences.',
          'De-energize threatened overhead distribution lines if arcing risk increases.',
          'Keep access road clear for ingress/egress of Type 3 fire engines.'
        ]),
        'DEMO DATA: Pre-seeded illustrative assessment. Upload a custom photo or run live Gemini analysis for real-time multimodal interpretation.',
        'Active orange flame front along steep dry hillside, dense dark convective smoke column, fire engine and command vehicles positioned along perimeter road, utility poles running through smoke corridor.',
        0,
        null,
        '2026-11-30T15:30:00Z'
      ],
      [
        'ASM-2026-003',
        'INC-2026-003',
        'sample_earthquake_rubble_1796103908661.jpg',
        '/src/assets/images/sample_earthquake_rubble_1796103908661.jpg',
        'Demo Sample',
        'Demo Simulation',
        'Earthquake',
        'High',
        'Severe diagonal shear cracking on multi-story concrete-and-brick facade, shattered upper-story windows, downed overhead cables, and deep longitudinal pavement fissure.',
        'Corner structural bay exhibits spalled concrete and exposed brick infill; unsafe for occupancy pending engineer shoring.',
        'Asphalt roadway split longitudinally; overhead utility wires sagging to street level creating electrocution and trip hazards.',
        JSON.stringify([
          'Establish 30-meter collapse exclusion zone around fractured corner building.',
          'Verify power de-energization on downed overhead lines before debris clearing.',
          'Barricade fissured roadway lane and reroute emergency traffic.'
        ]),
        'DEMO DATA: Pre-seeded illustrative assessment. Upload a custom photo or run live Gemini analysis for real-time multimodal interpretation.',
        'Multi-story concrete building with severe corner cracking and shattered glazing, red brick rubble covering sidewalk, inspector in reflective vest assessing sagging utility cables, cracked asphalt street.',
        1,
        'Red-tagged by Charlie Structural Assessment (Demo Ground Truth).',
        '2026-11-29T10:25:00Z'
      ]
    ];

    for (const asm of demoAssessments) insertAssessment.run(...asm);
  });

  clearAndSeed();
  seedDemoCandidates();
}

export function generateNextId(
  table: 'incidents' | 'response_teams' | 'rescue_operations' | 'resources' | 'image_assessments' | 'incident_candidates',
  prefix: string
): string {
  const rows = db.prepare(`SELECT id FROM ${table}`).all() as Array<{ id: string }>;
  let maxNum = 0;
  for (const row of rows) {
    const match = row.id.match(/(\d+)$/);
    if (match) {
      const n = Number.parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  const next = String(maxNum + 1).padStart(3, '0');
  return `${prefix}-${next}`;
}
