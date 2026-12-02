const test = require('node:test');
const assert = require('node:assert/strict');
const { scoreSkill, rankMatches } = require('../lib/matchmaker');

test('exact match scores 100', () => {
    assert.equal(scoreSkill('Embedded C', 'embedded c').score, 100);
});

test('synonyms in the same domain score 80', () => {
    assert.equal(scoreSkill('self-driving', 'ROS2').score, 80);
    assert.equal(scoreSkill('firmware', 'Embedded C').score, 80);
    assert.equal(scoreSkill('OpenCV', 'Computer Vision').score, 80);
});

test('unrelated skills score 0', () => {
    assert.equal(scoreSkill('Computer Vision', 'React').score, 0);
    assert.equal(scoreSkill('', 'React').score, 0);
});

test('rankMatches ranks, filters unavailable students and the creator', () => {
    const projects = [{ Project_ID: 1, Project_Name: 'Rover', Missing_Skill_Needed: 'self-driving', Creator_ID: 3 }];
    const students = [
        { Student_ID: 1, Name: 'Ann', Primary_Skill: 'ROS2', Availability_Status: 1 },
        { Student_ID: 2, Name: 'Bob', Primary_Skill: 'Self-Driving', Availability_Status: 1 },
        { Student_ID: 3, Name: 'Cy (creator)', Primary_Skill: 'ROS2', Availability_Status: 1 },
        { Student_ID: 4, Name: 'Di (busy)', Primary_Skill: 'ROS2', Availability_Status: 0 },
        { Student_ID: 5, Name: 'Ed', Primary_Skill: 'React', Availability_Status: 1 }
    ];
    const [res] = rankMatches(projects, students);
    assert.deepEqual(res.candidates.map(c => c.Name), ['Bob', 'Ann']);
    assert.equal(res.candidates[0].score, 100);
});
