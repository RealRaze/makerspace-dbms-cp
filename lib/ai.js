// AI / NLP Heuristic Skill Inference Engine
// Evaluates project titles, extracts domain semantics, and infers required engineering skills.

const DOMAIN_RULES = [
    {
        domain: 'Power Electronics & Energy',
        triggers: [['battery', 5], ['bms', 5], ['electric vehicle', 5], ['ev', 4], ['power electronics', 5], ['charger', 4], ['inverter', 4], ['solar', 4]],
        primarySkill: 'Power Electronics',
        skills: ['Power Electronics', 'PCB Design', 'Embedded C', 'Hardware']
    },
    {
        domain: 'Electronics & Circuit Design',
        triggers: [['pcb', 5], ['circuit', 4], ['schematic', 5], ['kicad', 5], ['altium', 5], ['soldering', 4], ['hardware', 3]],
        primarySkill: 'PCB Design',
        skills: ['PCB Design', 'Hardware', 'Electronics', 'Embedded C']
    },
    {
        domain: 'Robotics & Autonomous Navigation',
        triggers: [['delivery bot', 5], ['robot', 5], ['bot', 4], ['bots', 4], ['rover', 5], ['drone', 5], ['quadcopter', 5], ['uav', 5], ['autonomous', 4], ['submarine', 5], ['ros2', 5], ['slam', 5], ['line follower', 5], ['turret', 4], ['arm', 3]],
        primarySkill: 'Robotics',
        skills: ['Robotics', 'ROS2', 'Computer Vision', 'C++']
    },
    {
        domain: 'Computer Vision & Optical Sensing',
        triggers: [['vision', 5], ['opencv', 5], ['face', 4], ['camera', 4], ['detection', 4], ['yolo', 5], ['image processing', 5], ['mirror', 3], ['tracking', 3], ['surveillance', 4]],
        primarySkill: 'Computer Vision',
        skills: ['Computer Vision', 'OpenCV', 'Python', 'Deep Learning']
    },
    {
        domain: 'Artificial Intelligence & Deep Learning',
        triggers: [['neural', 5], ['deep learning', 5], ['machine learning', 5], ['ai', 3], ['classifier', 4], ['nlp', 5], ['predict', 3], ['style transfer', 5], ['intelligent', 3]],
        primarySkill: 'Machine Learning',
        skills: ['Machine Learning', 'Python', 'Deep Learning', 'ROS2']
    },
    {
        domain: 'IoT & Environmental Telemetry',
        triggers: [['iot', 4], ['weather', 5], ['air quality', 5], ['greenhouse', 5], ['air', 3], ['pollution', 4], ['humidity', 4], ['temperature', 4], ['soil', 4], ['smart', 2], ['telemetry', 5], ['station', 3]],
        primarySkill: 'IoT',
        skills: ['IoT', 'Embedded C', 'Sensors', 'Python']
    },
    {
        domain: 'Embedded Firmware & Microcontrollers',
        triggers: [['lock', 4], ['door', 3], ['rfid', 5], ['wearable', 5], ['health tracker', 5], ['firmware', 5], ['microcontroller', 5], ['arduino', 5], ['stm32', 5], ['esp32', 5], ['dispenser', 3]],
        primarySkill: 'Embedded C',
        skills: ['Embedded C', 'Firmware', 'IoT', 'C++']
    },
    {
        domain: 'Mechanical Design & Fabrication',
        triggers: [['frame', 4], ['chassis', 4], ['casing', 4], ['enclosure', 4], ['3d print', 5], ['3d', 3], ['cad', 5], ['solidworks', 5], ['mechanical', 4], ['bracket', 4]],
        primarySkill: 'CAD Design',
        skills: ['CAD Design', '3D Printing', 'Mechanical Design']
    },
    {
        domain: 'Web & Fullstack Applications',
        triggers: [['web', 4], ['dashboard', 4], ['portal', 4], ['fullstack', 5], ['cloud', 3], ['database', 3], ['api', 3], ['inventory', 3]],
        primarySkill: 'React',
        skills: ['React', 'Node.js', 'Python', 'SQL']
    }
];

function inferSkillsFromTitle(title) {
    const raw = String(title || '').toLowerCase().trim();
    if (!raw) {
        return {
            domain: '',
            primarySkill: '',
            skills: [],
            confidence: 0,
            matchedKeywords: []
        };
    }

    const scored = [];

    for (const rule of DOMAIN_RULES) {
        let score = 0;
        const matchedKeywords = [];
        for (const [trig, weight] of rule.triggers) {
            if (raw.includes(trig)) {
                score += weight;
                matchedKeywords.push(trig);
            }
        }
        if (score > 0) {
            scored.push({
                domain: rule.domain,
                primarySkill: rule.primarySkill,
                skills: rule.skills,
                confidence: Math.min(Math.round(45 + score * 12), 99),
                matchedKeywords
            });
        }
    }

    scored.sort((a, b) => b.confidence - a.confidence);

    if (!scored.length) {
        // Fallback for generic technical titles
        return {
            domain: 'General Engineering',
            primarySkill: 'Python',
            skills: ['Python', 'Embedded C', 'CAD Design', 'IoT'],
            confidence: 50,
            matchedKeywords: []
        };
    }

    return scored[0];
}

module.exports = { inferSkillsFromTitle, DOMAIN_RULES };
