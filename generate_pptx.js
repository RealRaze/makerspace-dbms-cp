const pptxgen = require('pptxgenjs');
const path = require('path');

const pres = new pptxgen();
pres.layout = 'LAYOUT_16x9';
pres.author = 'DBMS Project Team';
pres.company = 'Makerspace Management Platform';
pres.subject = 'DBMS Course Project Presentation';
pres.title = 'Makerspace DBMS Project Presentation';

// Palette
const THEME = {
    bg: '0F172A',         // Slate 900
    card: '1E293B',       // Slate 800
    cardLight: '334155',  // Slate 700
    text: 'F8FAFC',       // Slate 50
    muted: '94A3B8',      // Slate 400
    accent: '6366F1',     // Indigo 500
    accentLight: '818CF8',// Indigo 400
    teal: '0EA5E9',       // Sky 500
    emerald: '10B981',    // Emerald 500
    amber: 'F59E0B',      // Amber 500
    rose: 'F43F5E'        // Rose 500
};

function addHeader(slide, category, title) {
    // Category pill
    slide.addShape(pres.ShapeType.roundRect, {
        x: 0.8, y: 0.5, w: 2.2, h: 0.35,
        fill: { color: THEME.cardLight },
        rectRadius: 0.15
    });
    slide.addText(category.toUpperCase(), {
        x: 0.8, y: 0.5, w: 2.2, h: 0.35,
        fontSize: 9, fontFace: 'Arial', bold: true, color: THEME.accentLight, align: 'center', valign: 'middle'
    });

    // Main Title
    slide.addText(title, {
        x: 0.8, y: 0.95, w: 11.5, h: 0.65,
        fontSize: 24, fontFace: 'Arial', bold: true, color: THEME.text
    });
}

// -------------------------------------------------------------
// SLIDE 1: Title Slide
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };

    // Decorative glow shape
    slide.addShape(pres.ShapeType.roundRect, {
        x: 1.0, y: 1.2, w: 11.3, h: 5.0,
        fill: { color: THEME.card },
        line: { color: THEME.accent, width: 1.5 },
        rectRadius: 0.2
    });

    slide.addText('DBMS COURSE PROJECT', {
        x: 1.5, y: 1.8, w: 10.3, h: 0.4,
        fontSize: 12, fontFace: 'Arial', bold: true, color: THEME.accentLight, letterSpacing: 2
    });

    slide.addText('Smart Makerspace Platform', {
        x: 1.5, y: 2.3, w: 10.3, h: 1.1,
        fontSize: 38, fontFace: 'Arial', bold: true, color: THEME.text
    });

    slide.addText('Enterprise Hardware Inventory, ACID Concurrency Control, BCNF Normalization & Real-Time Bill of Materials (BOM)', {
        x: 1.5, y: 3.5, w: 9.8, h: 0.8,
        fontSize: 15, fontFace: 'Arial', color: THEME.muted
    });

    const pills = ['BCNF Normalization', 'ACID Row Locks', 'Stored Procedures', 'BOM Feasibility', 'Acoustic Sound & Barcodes'];
    pills.forEach((p, idx) => {
        slide.addShape(pres.ShapeType.roundRect, {
            x: 1.5 + (idx * 2.0), y: 4.8, w: 1.85, h: 0.4,
            fill: { color: THEME.cardLight }, rectRadius: 0.1
        });
        slide.addText(p, {
            x: 1.5 + (idx * 2.0), y: 4.8, w: 1.85, h: 0.4,
            fontSize: 9, fontFace: 'Arial', bold: true, color: THEME.text, align: 'center', valign: 'middle'
        });
    });
}

// -------------------------------------------------------------
// SLIDE 2: Problem Statement & Motivation
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };
    addHeader(slide, 'Project Motivation', 'Operational Challenges in College Makerspaces');

    const challenges = [
        { title: 'Concurrent Checkout Collisions', desc: 'When multiple students borrow scarce items (e.g. Raspberry Pis) simultaneously, application-level checks cause race conditions and negative inventory.', color: THEME.rose },
        { title: 'Redundant & Unnormalized Data', desc: 'Skills stored as flat strings in student profiles cause update anomalies, partial dependencies, and make multi-skill search impossible.', color: THEME.amber },
        { title: 'Project BOM Blindness', desc: 'Projects are started without knowing if the required hardware parts (sensors, microcontrollers) are actually in stock, leading to abandoned lab builds.', color: THEME.teal },
        { title: 'Lack of Hardware Accountability', desc: 'No reputation or credit score for borrowers; overdue items remain unreturned with zero automated feedback loops or tracking.', color: THEME.accentLight }
    ];

    challenges.forEach((c, i) => {
        const x = 0.8 + (i % 2) * 5.9;
        const y = 1.8 + Math.floor(i / 2) * 2.5;
        slide.addShape(pres.ShapeType.roundRect, {
            x, y, w: 5.6, h: 2.2,
            fill: { color: THEME.card }, line: { color: c.color, width: 1.5 }, rectRadius: 0.15
        });
        slide.addText(`0${i + 1}. ${c.title}`, {
            x: x + 0.3, y: y + 0.25, w: 5.0, h: 0.4,
            fontSize: 14, fontFace: 'Arial', bold: true, color: c.color
        });
        slide.addText(c.desc, {
            x: x + 0.3, y: y + 0.75, w: 5.0, h: 1.2,
            fontSize: 11, fontFace: 'Arial', color: THEME.text, lineSpacing: 16
        });
    });
}

// -------------------------------------------------------------
// SLIDE 3: Relational Architecture & ER Model
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };
    addHeader(slide, 'Relational Model', 'Entity-Relationship (ER) Architecture');

    const entities = [
        { name: 'Students', desc: 'PK: Student_ID\nAttributes: Name, Email, Karma_Score, Availability_Status', tag: 'Core Entity' },
        { name: 'Hardware_Vault', desc: 'PK: Item_ID\nAttributes: Item_Name, Total_Stock, Current_Available, Reorder_Point', tag: 'Inventory' },
        { name: 'Checkouts & Log', desc: 'PK: Checkout_ID | Log_ID\nFKs: Student_ID, Item_ID\nTracks borrows, inspection state & log', tag: 'Transactional' },
        { name: 'Skills & Junctions', desc: 'PK: Skill_ID\nJunctions: Student_Skills, Project_Skills\nAttributes: Category, Proficiency', tag: 'M:N Relations' },
        { name: 'Active_Projects', desc: 'PK: Project_ID\nFK: Creator_ID (Students)\nModels lab innovation initiatives', tag: 'Innovation' },
        { name: 'Project_BOM', desc: 'Composite PK: (Project_ID, Item_ID)\nFKs: Active_Projects, Hardware_Vault\nQuantity_Required specification', tag: 'Engineering BOM' }
    ];

    entities.forEach((e, i) => {
        const x = 0.8 + (i % 3) * 3.9;
        const y = 1.8 + Math.floor(i / 3) * 2.5;
        slide.addShape(pres.ShapeType.roundRect, {
            x, y, w: 3.7, h: 2.2,
            fill: { color: THEME.card }, line: { color: THEME.cardLight, width: 1 }, rectRadius: 0.12
        });
        slide.addText(e.tag.toUpperCase(), {
            x: x + 0.25, y: y + 0.2, w: 3.2, h: 0.25,
            fontSize: 8, fontFace: 'Arial', bold: true, color: THEME.accentLight
        });
        slide.addText(e.name, {
            x: x + 0.25, y: y + 0.45, w: 3.2, h: 0.35,
            fontSize: 13, fontFace: 'Arial', bold: true, color: THEME.text
        });
        slide.addText(e.desc, {
            x: x + 0.25, y: y + 0.85, w: 3.2, h: 1.1,
            fontSize: 9.5, fontFace: 'Arial', color: THEME.muted, lineSpacing: 14
        });
    });
}

// -------------------------------------------------------------
// SLIDE 4: Schema Normalization (1NF -> BCNF)
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };
    addHeader(slide, 'Database Theory', 'Schema Normalization: Step-by-Step BCNF Proof');

    const steps = [
        {
            stage: '1NF (Atomic Attributes)',
            status: 'Eliminated Multi-Valued Attributes',
            detail: 'Initial schema stored comma-separated skills in Students (e.g. "C++, Robotics, CAD"). Decomposed into atomic Skill tuples, satisfying First Normal Form.'
        },
        {
            stage: '2NF (No Partial Dependencies)',
            status: 'Composite Key Decoupling',
            detail: 'In Student_Skills(Student_ID, Skill_ID), non-key attribute Proficiency depends strictly on the entire composite key {Student_ID, Skill_ID}, not a subset.'
        },
        {
            stage: '3NF (No Transitive Dependencies)',
            status: 'Eliminated A -> B -> C Chains',
            detail: 'In Checkouts, due dates and return status depend directly on Checkout_ID. Student details (e.g., student email or karma) are not stored in Checkouts.'
        },
        {
            stage: 'BCNF (Boyce-Codd Normal Form)',
            status: 'Superkey Determinant Invariant',
            detail: 'For every non-trivial functional dependency X -> Y across all 12 normalized tables, X is a superkey. Zero overlapping candidate key anomalies exist.'
        }
    ];

    steps.forEach((s, i) => {
        const y = 1.8 + (i * 1.25);
        slide.addShape(pres.ShapeType.roundRect, {
            x: 0.8, y, w: 11.7, h: 1.1,
            fill: { color: THEME.card }, line: { color: THEME.cardLight, width: 1 }, rectRadius: 0.1
        });
        slide.addText(s.stage, {
            x: 1.1, y: y + 0.15, w: 3.2, h: 0.3,
            fontSize: 12, fontFace: 'Arial', bold: true, color: THEME.teal
        });
        slide.addText(s.status, {
            x: 1.1, y: y + 0.5, w: 3.2, h: 0.4,
            fontSize: 10, fontFace: 'Arial', bold: true, color: THEME.accentLight
        });
        slide.addText(s.detail, {
            x: 4.5, y: y + 0.15, w: 7.7, h: 0.8,
            fontSize: 9.5, fontFace: 'Arial', color: THEME.text, lineSpacing: 14
        });
    });
}

// -------------------------------------------------------------
// SLIDE 5: ACID Transactions & Concurrency Control
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };
    addHeader(slide, 'ACID Concurrency', 'Zero-Race-Condition Stored Procedure');

    // Left Code box
    slide.addShape(pres.ShapeType.roundRect, {
        x: 0.8, y: 1.8, w: 6.2, h: 4.8,
        fill: { color: '090D16' }, line: { color: THEME.cardLight, width: 1 }, rectRadius: 0.15
    });
    const code = [
        'CREATE PROCEDURE sp_checkout_item(...)',
        'BEGIN',
        '  START TRANSACTION;',
        '  -- Pessimistic row-level exclusive lock',
        '  SELECT Current_Available INTO v_avail',
        '  FROM Hardware_Vault WHERE Item_ID = p_id',
        '  FOR UPDATE;',
        '',
        '  -- Check quantity & reservation buffer',
        '  IF v_avail < p_qty THEN',
        '    ROLLBACK;',
        '    SET out_code = 400;',
        '  ELSE',
        '    UPDATE Hardware_Vault',
        '    SET Current_Available = Current_Available - p_qty',
        '    WHERE Item_ID = p_id;',
        '    INSERT INTO Checkouts ...;',
        '    INSERT INTO Checkout_Log ...;',
        '    COMMIT;',
        '    SET out_code = 200;',
        '  END IF;',
        'END;'
    ].join('\n');
    slide.addText(code, {
        x: 1.1, y: 2.0, w: 5.6, h: 4.4,
        fontSize: 8.5, fontFace: 'Courier New', color: '38BDF8', lineSpacing: 12
    });

    // Right Explanation Cards
    const acid = [
        { letter: 'A', name: 'Atomicity', desc: 'Hardware deduction, checkout creation, and audit logging succeed as one unit or completely roll back.' },
        { letter: 'C', name: 'Consistency', desc: 'Database invariants (Current_Available >= 0, foreign key referential integrity) strictly preserved.' },
        { letter: 'I', name: 'Isolation', desc: 'SELECT ... FOR UPDATE prevents Phantom Reads & Dirty Reads during concurrent checkouts.' },
        { letter: 'D', name: 'Durability', desc: 'Committed borrow operations are guaranteed permanent via MySQL write-ahead redo logs.' }
    ];

    acid.forEach((a, i) => {
        const y = 1.8 + (i * 1.2);
        slide.addShape(pres.ShapeType.roundRect, {
            x: 7.3, y, w: 5.2, h: 1.05,
            fill: { color: THEME.card }, line: { color: THEME.accent, width: 1 }, rectRadius: 0.1
        });
        slide.addText(a.letter, {
            x: 7.5, y: y + 0.15, w: 0.6, h: 0.7,
            fontSize: 22, fontFace: 'Arial', bold: true, color: THEME.accentLight, align: 'center', valign: 'middle'
        });
        slide.addText(a.name, {
            x: 8.2, y: y + 0.12, w: 4.1, h: 0.3,
            fontSize: 12, fontFace: 'Arial', bold: true, color: THEME.text
        });
        slide.addText(a.desc, {
            x: 8.2, y: y + 0.42, w: 4.1, h: 0.55,
            fontSize: 9, fontFace: 'Arial', color: THEME.muted, lineSpacing: 12
        });
    });
}

// -------------------------------------------------------------
// SLIDE 6: Bill of Materials (BOM) Feasibility Engine
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };
    addHeader(slide, 'BOM Engine', 'Real-Time "Can We Build This?" Evaluation');

    slide.addShape(pres.ShapeType.roundRect, {
        x: 0.8, y: 1.8, w: 11.7, h: 1.4,
        fill: { color: THEME.card }, line: { color: THEME.teal, width: 1.5 }, rectRadius: 0.15
    });
    slide.addText('SQL View: v_project_bom_feasibility', {
        x: 1.1, y: 1.95, w: 10.0, h: 0.35,
        fontSize: 13, fontFace: 'Arial', bold: true, color: THEME.teal
    });
    slide.addText('Evaluates multi-item engineering bills of material (BOM) against current stock in the Hardware Vault in a single aggregated relational pass, providing instant readiness metrics for creators and faculty.', {
        x: 1.1, y: 2.35, w: 11.0, h: 0.65,
        fontSize: 10, fontFace: 'Arial', color: THEME.text, lineSpacing: 15
    });

    const states = [
        {
            state: 'READY_TO_BUILD',
            badge: ' Full Stock Available',
            color: THEME.emerald,
            desc: 'Every item in Project_BOM has Hardware_Vault.Current_Available >= Quantity_Required. Students can immediately commence assembly.'
        },
        {
            state: 'PARTS_SHORTAGE',
            badge: ' Missing Components',
            color: THEME.rose,
            desc: 'One or more required components (e.g. LiDAR or Servos) are exhausted. Lab admin receives a restock prompt.'
        },
        {
            state: 'NO_BOM_DEFINED',
            badge: ' Pending Specification',
            color: THEME.muted,
            desc: 'Project exists in active ideas phase but has not yet linked hardware component parts in the Project_BOM junction table.'
        }
    ];

    states.forEach((s, i) => {
        const x = 0.8 + (i * 4.0);
        slide.addShape(pres.ShapeType.roundRect, {
            x, y: 3.5, w: 3.7, h: 3.1,
            fill: { color: THEME.card }, line: { color: s.color, width: 1.5 }, rectRadius: 0.15
        });
        slide.addText(s.badge, {
            x: x + 0.25, y: 3.75, w: 3.2, h: 0.3,
            fontSize: 10, fontFace: 'Arial', bold: true, color: s.color
        });
        slide.addText(s.state, {
            x: x + 0.25, y: 4.1, w: 3.2, h: 0.4,
            fontSize: 13, fontFace: 'Arial', bold: true, color: THEME.text
        });
        slide.addText(s.desc, {
            x: x + 0.25, y: 4.6, w: 3.2, h: 1.8,
            fontSize: 9.5, fontFace: 'Arial', color: THEME.muted, lineSpacing: 14
        });
    });
}

// -------------------------------------------------------------
// SLIDE 7: Student Karma & Two-Stage Return Inspection
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };
    addHeader(slide, 'Accountability', 'Karma Reputation & Two-Stage Return Inspection');

    const karmaFeatures = [
        {
            title: 'On-Time Approval (+3 Karma)',
            desc: 'Student clicks "Apply for Return" with a condition note; Admin physically inspects & approves to restore stock via sp_return_item.',
            stat: '+3', color: THEME.emerald
        },
        {
            title: 'Overdue Penalty (-5 / Day)',
            desc: 'Late returns compute fn_days_overdue automatically and deduct 5 Karma points per day late (floored at 10); <40 Karma blocks checkouts.',
            stat: '-5/d', color: THEME.amber
        },
        {
            title: 'Defect Quarantine (-15 Karma)',
            desc: 'If Admin flags damaged hardware on return, item is quarantined (stock NOT restored), critical alert fires, and -15 Karma applies.',
            stat: '-15', color: THEME.rose
        }
    ];

    karmaFeatures.forEach((k, i) => {
        const x = 0.8 + (i * 4.0);
        slide.addShape(pres.ShapeType.roundRect, {
            x, y: 1.8, w: 3.7, h: 2.2,
            fill: { color: THEME.card }, line: { color: k.color, width: 1.5 }, rectRadius: 0.15
        });
        slide.addText(k.stat, {
            x: x + 0.25, y: 2.0, w: 3.2, h: 0.6,
            fontSize: 26, fontFace: 'Arial', bold: true, color: k.color
        });
        slide.addText(k.title, {
            x: x + 0.25, y: 2.65, w: 3.2, h: 0.35,
            fontSize: 12, fontFace: 'Arial', bold: true, color: THEME.text
        });
        slide.addText(k.desc, {
            x: x + 0.25, y: 3.05, w: 3.2, h: 0.85,
            fontSize: 9, fontFace: 'Arial', color: THEME.muted, lineSpacing: 13
        });
    });

    // Bottom explanation box
    slide.addShape(pres.ShapeType.roundRect, {
        x: 0.8, y: 4.3, w: 11.7, h: 2.3,
        fill: { color: THEME.cardLight }, rectRadius: 0.15
    });
    slide.addText('Two-Stage Hardware Quality Gate & Synonym-Aware AI Matchmaker', {
        x: 1.1, y: 4.5, w: 10.5, h: 0.35,
        fontSize: 13, fontFace: 'Arial', bold: true, color: THEME.text
    });
    slide.addText('Instead of blindly restoring broken hardware on student click, Checkouts track Inspection_Status (NONE -> PENDING -> APPROVED/DEFECTIVE) alongside Condition_Notes. In parallel, the AI Skill Inference & Synonym Matchmaker reads project titles to autofill missing engineering fields and rank available peers accurately.', {
        x: 1.1, y: 4.95, w: 11.0, h: 1.4,
        fontSize: 10, fontFace: 'Arial', color: THEME.text, lineSpacing: 16
    });
}

// -------------------------------------------------------------
// SLIDE 8: Physical Lab Integration (Audio & Barcodes)
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };
    addHeader(slide, 'Physical Integration', 'Hardware Barcode Sheets & Real-Time Acoustic Feedback');

    // Left card: Audio engine
    slide.addShape(pres.ShapeType.roundRect, {
        x: 0.8, y: 1.8, w: 5.7, h: 4.8,
        fill: { color: THEME.card }, line: { color: THEME.teal, width: 1.5 }, rectRadius: 0.15
    });
    slide.addText('Web Audio API Sound Synthesizer', {
        x: 1.1, y: 2.1, w: 5.1, h: 0.4,
        fontSize: 14, fontFace: 'Arial', bold: true, color: THEME.teal
    });
    slide.addText('Synthesizes responsive acoustic cues using the browser Web Audio oscillator (no external audio files needed):', {
        x: 1.1, y: 2.55, w: 5.1, h: 0.6,
        fontSize: 10, fontFace: 'Arial', color: THEME.muted
    });
    const sounds = [
        { name: 'Scan & Checkout Chime', freq: 'Two-tone (587 Hz -> 880 Hz)', desc: 'Plays on successful barcode scan or checkout authorization.' },
        { name: 'Return Bell', freq: 'High-pitch ping (1046 Hz C6)', desc: 'Plays when hardware is returned to vault.' },
        { name: 'Rejection Sawtooth', freq: 'Low buzz (160 Hz -> 120 Hz)', desc: 'Plays on insufficient stock or unauthorized actions.' }
    ];
    sounds.forEach((s, idx) => {
        const sy = 3.3 + (idx * 1.05);
        slide.addText(s.name, { x: 1.1, y: sy, w: 5.1, h: 0.25, fontSize: 11, fontFace: 'Arial', bold: true, color: THEME.text });
        slide.addText(`${s.freq} — ${s.desc}`, { x: 1.1, y: sy + 0.25, w: 5.1, h: 0.55, fontSize: 9, fontFace: 'Arial', color: THEME.muted });
    });

    // Right card: Barcode printing
    slide.addShape(pres.ShapeType.roundRect, {
        x: 6.8, y: 1.8, w: 5.7, h: 4.8,
        fill: { color: THEME.card }, line: { color: THEME.accent, width: 1.5 }, rectRadius: 0.15
    });
    slide.addText('Printable Barcode & QR Sheet (/labels.html)', {
        x: 7.1, y: 2.1, w: 5.1, h: 0.4,
        fontSize: 14, fontFace: 'Arial', bold: true, color: THEME.accentLight
    });
    slide.addText('Pre-formatted print layout ready for sticker label sheets:', {
        x: 7.1, y: 2.55, w: 5.1, h: 0.6,
        fontSize: 10, fontFace: 'Arial', color: THEME.muted
    });
    const labelPoints = [
        { title: 'True Code39 Barcodes', desc: 'Embedded Libre Barcode 39 font renders clean scannable barcodes for physical 1D USB laser scanners.' },
        { title: 'Dynamic QR Codes', desc: 'Camera QR codes for all 67 items and 30 students for contactless mobile phone scanning.' },
        { title: 'Ready for Physical Lab Tagging', desc: 'Lab managers can print sheet and stick labels directly onto Arduino boxes, sensors, and student ID cards.' }
    ];
    labelPoints.forEach((lp, idx) => {
        const ly = 3.3 + (idx * 1.05);
        slide.addText(lp.title, { x: 7.1, y: ly, w: 5.1, h: 0.25, fontSize: 11, fontFace: 'Arial', bold: true, color: THEME.text });
        slide.addText(lp.desc, { x: 7.1, y: ly + 0.25, w: 5.1, h: 0.55, fontSize: 9, fontFace: 'Arial', color: THEME.muted });
    });
}

// -------------------------------------------------------------
// SLIDE 9: System Verification & Test Results
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };
    addHeader(slide, 'Verification', 'Comprehensive Testing & Academic Rigor');

    const metrics = [
        { num: '12 / 12', label: 'Integration Tests Passed', desc: 'Zero failures across ACID concurrency, stock constraints, and auth.', color: THEME.emerald },
        { num: '100%', label: 'ACID Concurrency Tested', desc: 'Multi-connection race tests prove zero negative inventory possible.', color: THEME.teal },
        { num: '12 Tables', label: 'BCNF Normalized Schema', desc: 'Zero partial or transitive dependencies across all relational entities.', color: THEME.accentLight },
        { num: '16+ APIs', label: 'HTTP 200 Smoke Verified', desc: 'All REST API endpoints, return inspection & analytical views verified.', color: THEME.amber }
    ];

    metrics.forEach((m, i) => {
        const x = 0.8 + (i * 3.0);
        slide.addShape(pres.ShapeType.roundRect, {
            x, y: 1.8, w: 2.75, h: 2.4,
            fill: { color: THEME.card }, line: { color: m.color, width: 1.5 }, rectRadius: 0.15
        });
        slide.addText(m.num, {
            x: x + 0.2, y: 2.05, w: 2.35, h: 0.6,
            fontSize: 24, fontFace: 'Arial', bold: true, color: m.color, align: 'center'
        });
        slide.addText(m.label, {
            x: x + 0.2, y: 2.7, w: 2.35, h: 0.35,
            fontSize: 11, fontFace: 'Arial', bold: true, color: THEME.text, align: 'center'
        });
        slide.addText(m.desc, {
            x: x + 0.2, y: 3.1, w: 2.35, h: 0.9,
            fontSize: 8.5, fontFace: 'Arial', color: THEME.muted, align: 'center', lineSpacing: 12
        });
    });

    // Documentation box
    slide.addShape(pres.ShapeType.roundRect, {
        x: 0.8, y: 4.5, w: 11.7, h: 2.1,
        fill: { color: THEME.cardLight }, rectRadius: 0.15
    });
    slide.addText('Comprehensive Academic Deliverables Included', {
        x: 1.1, y: 4.7, w: 10.5, h: 0.35,
        fontSize: 13, fontFace: 'Arial', bold: true, color: THEME.text
    });
    slide.addText('1. ER_AND_NORMALIZATION.md & Makerspace_IEEE_Paper.docx — BCNF proofs, Block Diagram & Mathematical Model.\n2. Execution_Steps.pdf — One-page reproducible setup, Docker launch & verification guide.\n3. Swagger OpenAPI (/api-docs.html) & Complete MySQL Schema (schema.sql, migrate_v3_dbms.sql).', {
        x: 1.1, y: 5.15, w: 11.0, h: 1.2,
        fontSize: 10, fontFace: 'Arial', color: THEME.text, lineSpacing: 16
    });
}

// -------------------------------------------------------------
// SLIDE 10: Conclusion & Live Demonstration
// -------------------------------------------------------------
{
    const slide = pres.addSlide();
    slide.background = { color: THEME.bg };

    slide.addShape(pres.ShapeType.roundRect, {
        x: 1.0, y: 1.2, w: 11.3, h: 5.0,
        fill: { color: THEME.card },
        line: { color: THEME.emerald, width: 2 },
        rectRadius: 0.2
    });

    slide.addText('PROJECT DEMONSTRATION & VIVA', {
        x: 1.5, y: 1.8, w: 10.3, h: 0.4,
        fontSize: 12, fontFace: 'Arial', bold: true, color: THEME.emerald, letterSpacing: 2
    });

    slide.addText('Ready for Live Demonstration', {
        x: 1.5, y: 2.3, w: 10.3, h: 1.0,
        fontSize: 36, fontFace: 'Arial', bold: true, color: THEME.text
    });

    slide.addText('The Makerspace Management Platform is running live on macOS. All database triggers, stored procedures, concurrency locks, and BOM feasibility algorithms can be inspected and verified in real time.', {
        x: 1.5, y: 3.4, w: 9.8, h: 0.8,
        fontSize: 14, fontFace: 'Arial', color: THEME.muted, lineSpacing: 20
    });

    const links = [
        { label: 'Live App', url: 'http://localhost:3000' },
        { label: 'Barcodes', url: 'http://localhost:3000/labels.html' },
        { label: 'API Docs', url: 'http://localhost:3000/api-docs.html' },
        { label: 'HTML Slides', url: 'http://localhost:3000/slides.html' }
    ];

    links.forEach((l, idx) => {
        slide.addShape(pres.ShapeType.roundRect, {
            x: 1.5 + (idx * 2.5), y: 4.6, w: 2.3, h: 0.7,
            fill: { color: THEME.cardLight }, line: { color: THEME.accentLight, width: 1 }, rectRadius: 0.1
        });
        slide.addText(l.label, {
            x: 1.5 + (idx * 2.5), y: 4.7, w: 2.3, h: 0.25,
            fontSize: 11, fontFace: 'Arial', bold: true, color: THEME.text, align: 'center'
        });
        slide.addText(l.url, {
            x: 1.5 + (idx * 2.5), y: 4.95, w: 2.3, h: 0.25,
            fontSize: 8, fontFace: 'Arial', color: THEME.accentLight, align: 'center'
        });
    });
}

// Generate files
const outputPath = path.join(__dirname, 'Makerspace_DBMS_Project_Presentation.pptx');
const publicPath = path.join(__dirname, 'public', 'Makerspace_DBMS_Project_Presentation.pptx');

(async () => {
    await pres.writeFile({ fileName: outputPath });
    await pres.writeFile({ fileName: publicPath });
    console.log('PPTX created successfully at:');
    console.log('-', outputPath);
    console.log('-', publicPath);
})().catch(err => {
    console.error('Error generating PPTX:', err);
    process.exit(1);
});
