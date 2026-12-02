// Smart skill matching: synonym expansion + token overlap scoring + fuzzy stemming.
// Runs fully offline. Deterministic, fast, and transparent for DBMS evaluations.

// Domain mapping: broad terms & synonyms grouped together
const SKILL_GROUPS = [
    ['embedded c', 'c', 'c++', 'firmware', 'microcontroller', 'microcontrollers', 'arduino', 'stm32', 'embedded systems', 'embedded', 'avr', 'hardware', 'sensors', 'sensor', 'actuator', 'iot'],
    ['ros2', 'ros', 'robotics', 'robot', 'robots', 'robot operating system', 'autonomous', 'self driving', 'self-driving', 'navigation', 'slam', 'rover', 'drone'],
    ['computer vision', 'opencv', 'image processing', 'vision', 'machine vision', 'object detection', 'yolo', 'cv', 'camera'],
    ['python', 'scripting', 'automation', 'data science', 'numpy', 'pandas', 'software', 'programming'],
    ['machine learning', 'ml', 'ai', 'artificial intelligence', 'deep learning', 'tensorflow', 'pytorch', 'neural networks', 'models'],
    ['react', 'vue', 'javascript', 'frontend', 'front end', 'web dev', 'web development', 'html', 'css', 'node', 'nodejs', 'typescript', 'web'],
    ['cad', 'cad design', 'solidworks', 'fusion 360', 'fusion', '3d modeling', '3d modelling', 'mechanical design', 'mechanical', 'blender', 'drafting'],
    ['3d printing', '3d print', 'additive manufacturing', 'fdm', 'slicing', 'prototyping', 'fabrication'],
    ['pcb design', 'pcb', 'kicad', 'eagle', 'electronics', 'circuit design', 'circuits', 'circuit', 'schematic', 'altium', 'soldering', 'hardware'],
    ['iot', 'internet of things', 'mqtt', 'esp32', 'esp8266', 'wireless', 'sensors', 'sensor', 'telemetry'],
    ['fpga', 'verilog', 'vhdl', 'digital design', 'hdl'],
    ['power electronics', 'motor control', 'motors', 'battery', 'bms'],
    ['networking', 'tcp ip', 'sockets', 'communication protocols', 'can bus', 'modbus', 'i2c', 'spi', 'uart']
];

function normalize(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9+# ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function stem(w) {
    w = String(w || '').toLowerCase();
    if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
    if (w.endsWith('ing') && w.length > 5) return w.slice(0, -3);
    if (w.endsWith('ed') && w.length > 4) return w.slice(0, -2);
    if (w.endsWith('s') && !w.endsWith('ss') && w.length > 3) return w.slice(0, -1);
    return w;
}

function tokens(s) {
    return normalize(s).split(' ').filter(Boolean);
}

function groupsFor(skill) {
    const n = normalize(skill);
    const ts = tokens(skill);
    const stemmedTs = ts.map(stem);
    const hits = [];

    SKILL_GROUPS.forEach((group, idx) => {
        const hit = group.some(term => {
            const nt = normalize(term);
            if (nt === n) return true;
            // Short terms (<= 2 chars like 'c', 'r', 'ml', 'ai') must match as isolated tokens
            if (nt.length <= 2) {
                return ts.includes(nt);
            }
            // Multi-word phrase containment
            if (nt.includes(' ') && (n.includes(nt) || nt.includes(n))) {
                return true;
            }
            // Single word term: compare stem/token equality or prefix match (length >= 4)
            const termTokens = tokens(term);
            const termStems = termTokens.map(stem);
            return stemmedTs.some(st => termStems.some(kst =>
                st === kst ||
                (st.length >= 4 && kst.length >= 4 && (st.startsWith(kst) || kst.startsWith(st)))
            ));
        });
        if (hit) hits.push(idx);
    });
    return hits;
}

/**
 * Scores how well a student's skill covers a needed skill.
 * @returns {{score:number, reason:string}} score in [0, 100]
 */
function scoreSkill(needed, have) {
    const a = normalize(needed), b = normalize(have);
    if (!a || !b) return { score: 0, reason: 'no skill data' };
    if (a === b) return { score: 100, reason: 'exact match' };

    // Substring containment with word boundaries (length >= 4)
    if (a.length >= 4 && b.length >= 4 && (b.includes(a) || a.includes(b)) && (a.includes(' ') || b.includes(' '))) {
        return { score: 90, reason: 'direct skill match' };
    }

    const ga = groupsFor(needed), gb = groupsFor(have);
    const shared = ga.filter(g => gb.includes(g));
    if (shared.length) return { score: 80, reason: 'related skill (same domain)' };

    const ta = new Set(tokens(needed).map(stem));
    const tb = tokens(have).map(stem);
    const overlap = tb.filter(t => t.length > 2 && ta.has(t)).length;
    if (overlap) {
        const pct = overlap / Math.max(ta.size, tb.length);
        return { score: Math.round(50 + 30 * pct), reason: 'shared keywords' };
    }
    return { score: 0, reason: 'no relation' };
}

/**
 * Ranks available students for each project.
 * @param {Array<{Project_ID,Project_Name,Missing_Skill_Needed,Creator_ID}>} projects
 * @param {Array<{Student_ID,Name,Primary_Skill,Availability_Status,All_Skills?:string[]}>} students
 * @param {{minScore?:number, perProject?:number}} opts
 */
function rankMatches(projects, students, opts = {}) {
    const minScore = opts.minScore ?? 40;
    const perProject = opts.perProject ?? 4;
    return projects.map(p => {
        const candidates = students
            .filter(s => s.Availability_Status)
            .filter(s => s.Student_ID !== p.Creator_ID)
            .map(s => {
                // If student has multiple skills, test all of them and pick the highest score
                const skillsToTest = Array.isArray(s.All_Skills) && s.All_Skills.length
                    ? s.All_Skills
                    : [s.Primary_Skill];

                let best = { score: 0, reason: 'no relation', skillMatched: s.Primary_Skill };
                for (const sk of skillsToTest) {
                    const scored = scoreSkill(p.Missing_Skill_Needed, sk);
                    if (scored.score > best.score) {
                        best = { ...scored, skillMatched: sk };
                    }
                }

                return {
                    score: best.score,
                    reason: best.reason,
                    Student_ID: s.Student_ID,
                    Name: s.Name,
                    Primary_Skill: s.Primary_Skill,
                    Matched_Skill: best.skillMatched
                };
            })
            .filter(c => c.score >= minScore)
            .sort((x, y) => y.score - x.score || x.Name.localeCompare(y.Name))
            .slice(0, perProject);

        return {
            Project_ID: p.Project_ID,
            Project_Name: p.Project_Name,
            Missing_Skill_Needed: p.Missing_Skill_Needed,
            candidates
        };
    });
}

module.exports = { scoreSkill, rankMatches, normalize, SKILL_GROUPS };
