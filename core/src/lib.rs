use serde::Deserialize;
use std::collections::HashSet;
use wasm_bindgen::prelude::*;

const INPUT: &str = "Controlla i campi obbligatori e la lunghezza del testo.";
const TAG: &str = "Controlla i tag e il ruolo dei muscoli associati.";

#[derive(Deserialize)]
struct Tag {
    id: String,
    name: String,
    category: String,
}
#[derive(Deserialize)]
struct Link {
    tag_id: String,
    role: Option<String>,
}
#[derive(Deserialize)]
struct Exercise {
    id: String,
    name: String,
    tags: Vec<Link>,
    source_id: Option<String>,
}
fn text(value: &str, max: usize) -> Result<(), String> {
    // Match JavaScript string.length (UTF-16), including supplementary characters.
    if value.encode_utf16().count() > max
        || value
            .trim_matches(|c| matches!(c, '\u{0009}'..='\u{000d}' | '\u{0020}' | '\u{00a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}'))
            .is_empty()
    {
        return Err(INPUT.into());
    }
    Ok(())
}
#[wasm_bindgen]
pub fn validate_tag(json: &str) -> Result<(), String> {
    let tag: Tag = serde_json::from_str(json).map_err(|_| INPUT.to_string())?;
    text(&tag.id, 100)?;
    text(&tag.name, 100)?;
    if !["muscle", "movement", "equipment", "category", "custom"].contains(&tag.category.as_str()) {
        return Err("Categoria del tag non valida.".into());
    }
    Ok(())
}
#[wasm_bindgen]
pub fn validate_exercise(json: &str) -> Result<(), String> {
    let exercise: Exercise = serde_json::from_str(json).map_err(|_| INPUT.to_string())?;
    text(&exercise.id, 100)?;
    text(&exercise.name, 150)?;
    if let Some(source) = &exercise.source_id {
        text(source, 100)?;
    }
    let mut ids = HashSet::new();
    if exercise.tags.is_empty() || exercise.tags.iter().any(|link| !ids.insert(&link.tag_id)) {
        return Err("Associa almeno un tag all’esercizio, senza duplicati.".into());
    }
    for link in &exercise.tags {
        text(&link.tag_id, 100)?;
        if link
            .role
            .as_deref()
            .is_some_and(|role| !["primary", "secondary"].contains(&role))
        {
            return Err(TAG.into());
        }
    }
    Ok(())
}

#[derive(Deserialize)]
struct Folder {
    id: String,
    name: String,
    parent_id: Option<String>,
}
#[derive(Deserialize)]
struct Program {
    id: String,
    start_date: Option<String>,
    name: String,
    folder_id: Option<String>,
    weeks: Vec<Week>,
}
#[derive(Deserialize)]
struct Week {
    id: String,
    name: String,
    sessions: Vec<Session>,
}
#[derive(Deserialize)]
struct Session {
    id: String,
    day_index: Option<u8>,
    name: String,
    rows: Vec<ProgramRow>,
}
#[derive(Deserialize)]
struct ProgramRow {
    id: String,
    exercise_id: Option<String>,
    exercise_name: String,
    classification_id: Option<String>,
    classification_name: String,
    classification_group: Option<String>,
    classification_color: Option<String>,
    classification_group_name: Option<String>,
    role_tag: Option<RowTag>,
    sets: Option<u64>,
    reps: Option<u64>,
    intensity: String,
    notes: String,
    execution: Option<Execution>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Execution {
    sets: Vec<ExecutionSet>,
    comment: String,
    #[serde(rename = "countManual")]
    _count_manual: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ExecutionSet {
    weight: Option<f64>,
    reps: Option<f64>,
    rpe: Option<f64>,
    manual: std::collections::HashMap<String, bool>,
}
fn validate_execution(value: &Execution) -> Result<(), String> {
    if value.sets.is_empty() || value.sets.len() > 100 { return Err(INPUT.into()); }
    optional_text(&value.comment, 5000)?;
    for set in &value.sets {
        for number in [set.weight, set.reps, set.rpe].into_iter().flatten() {
            if !number.is_finite() || number <= 0.0 { return Err(INPUT.into()); }
        }
        if set.reps.is_some_and(|v| v.fract() != 0.0 || v > 9007199254740991.0)
            || set.rpe.is_some_and(|v| v > 10.0)
            || set.manual.iter().any(|(k, v)| !v || !["weight", "reps", "rpe"].contains(&k.as_str())) {
            return Err(INPUT.into());
        }
    }
    Ok(())
}
#[derive(Deserialize)]
struct RowTag {
    id: String,
    name: String,
    number: u64,
}
fn optional_text(value: &str, max: usize) -> Result<(), String> {
    if value.encode_utf16().count() > max {
        Err(INPUT.into())
    } else {
        Ok(())
    }
}
#[wasm_bindgen]
pub fn validate_folder(json: &str) -> Result<(), String> {
    let folder: Folder = serde_json::from_str(json).map_err(|_| INPUT.to_string())?;
    text(&folder.id, 100)?;
    text(&folder.name, 150)?;
    if let Some(parent) = &folder.parent_id {
        text(parent, 100)?;
    }
    Ok(())
}
fn calendar_ordinal(value: &str) -> Option<u64> {
    let b = value.as_bytes();
    if b.len() != 10
        || b[4] != b'-'
        || b[7] != b'-'
        || b.iter()
            .enumerate()
            .any(|(i, c)| i != 4 && i != 7 && !c.is_ascii_digit())
    {
        return None;
    }
    let y: u64 = value[..4].parse().ok()?;
    let m: usize = value[5..7].parse().ok()?;
    let d: u64 = value[8..].parse().ok()?;
    if y == 0 || !(1..=12).contains(&m) {
        return None;
    }
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let months = [
        31u64,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    if d == 0 || d > months[m - 1] {
        return None;
    }
    let prior = y - 1;
    Some(
        prior * 365 + prior / 4 - prior / 100
            + prior / 400
            + months[..m - 1].iter().sum::<u64>()
            + d
            - 1,
    )
}
#[wasm_bindgen]
pub fn validate_program(json: &str) -> Result<(), String> {
    let program: Program = serde_json::from_str(json).map_err(|_| INPUT.to_string())?;
    text(&program.id, 100)?;
    text(&program.name, 150)?;
    if let Some(folder) = &program.folder_id {
        text(folder, 100)?;
    }
    if program.weeks.is_empty() {
        return Err("Mantieni almeno una settimana.".into());
    }
    if let Some(start) = &program.start_date {
        let ordinal = calendar_ordinal(start).ok_or("Data iniziale del programma non valida.")?;
        if ordinal % 7 != 0
            || ordinal + program.weeks.len() as u64 * 7 - 1
                > calendar_ordinal("9999-12-31").unwrap()
        {
            return Err("La data iniziale deve essere un lunedì valido e le settimane entro il calendario supportato.".into());
        }
    }
    let mut ids = HashSet::new();
    for week in &program.weeks {
        text(&week.id, 100)?;
        text(&week.name, 150)?;
        if !ids.insert(&week.id) {
            return Err(INPUT.into());
        }
        let mut days = HashSet::new();
        for session in &week.sessions {
            match (program.start_date.is_some(), session.day_index) {
                (true, Some(day)) if day <= 6 && days.insert(day) => {}
                (false, None) => {}
                _ => {
                    return Err(
                        "Ogni giorno può contenere una sola sessione, da lunedì a domenica.".into(),
                    );
                }
            }
            text(&session.id, 100)?;
            text(&session.name, 150)?;
            if !ids.insert(&session.id) {
                return Err(INPUT.into());
            }
            for row in &session.rows {
                text(&row.id, 100)?;
                if !ids.insert(&row.id) {
                    return Err(INPUT.into());
                }
                if let Some(exercise) = &row.exercise_id {
                    text(exercise, 100)?;
                }
                optional_text(&row.exercise_name, 150)?;
                optional_text(&row.classification_name, 100)?;
                match (&row.classification_id, &row.classification_group) {
                    (None, None) if row.classification_name.is_empty() => {}
                    (Some(id), Some(group)) => {
                        text(id, 100)?;
                        text(group, 100)?;
                        text(&row.classification_name, 100)?;
                    }
                    _ => return Err(INPUT.into()),
                }
                if row.classification_id.is_none() && (row.classification_color.is_some() || row.classification_group_name.is_some() || row.role_tag.is_some()) {
                    return Err(INPUT.into());
                }
                if let Some(color) = &row.classification_color {
                    if color.len() != 7 || !color.starts_with('#') || !color[1..].bytes().all(|c| c.is_ascii_hexdigit()) { return Err(INPUT.into()); }
                }
                if let Some(group_name) = &row.classification_group_name { text(group_name, 100)?; }
                if let Some(tag) = &row.role_tag {
                    text(&tag.id, 100)?;
                    text(&tag.name, 100)?;
                    if tag.number == 0 || tag.number > 9007199254740991 { return Err(INPUT.into()); }
                }
                for count in [row.sets, row.reps].into_iter().flatten() {
                    if count == 0 || count > 9007199254740991 {
                        return Err(INPUT.into());
                    }
                }
                optional_text(&row.intensity, 5106)?;
                optional_text(&row.notes, 5000)?;
                if let Some(value) = &row.execution { validate_execution(value)?; }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn executed_series_validation() {
        let mut value = json!({"sets":[{"weight":72.5,"reps":5,"rpe":8,"manual":{"weight":true,"reps":true}}],"comment":"Coach","countManual":true});
        assert!(validate_execution(&serde_json::from_value(value.clone()).unwrap()).is_ok());
        value["sets"][0]["reps"] = json!(null);
        assert!(validate_execution(&serde_json::from_value(value.clone()).unwrap()).is_ok());
        for (key, number) in [("weight", 0.0), ("reps", 1.5), ("rpe", 11.0)] {
            let mut bad = value.clone(); bad["sets"][0][key] = json!(number);
            assert!(validate_execution(&serde_json::from_value(bad).unwrap()).is_err());
        }
        value["sets"][0]["manual"]["weight"] = json!(false);
        assert!(validate_execution(&serde_json::from_value(value.clone()).unwrap()).is_err());
        value["sets"] = json!([]);
        assert!(validate_execution(&serde_json::from_value(value).unwrap()).is_err());
    }
    #[test]
    fn program_calendar_dates_and_days() {
        let mut p = serde_json::json!({"id":"p","name":"P","folder_id":null,"start_date":"2026-10-19","weeks":[{"id":"w","name":"W","sessions":[]}]});
        assert!(validate_program(&p.to_string()).is_ok());
        for date in [
            "2026-02-30",
            "2026-10-20",
            "0000-01-03",
            "2026-1-1",
            "9999-12-27",
        ] {
            p["start_date"] = date.into();
            assert!(validate_program(&p.to_string()).is_err());
        }
        p["start_date"] = "2026-10-19".into();
        p["weeks"][0]["sessions"] =
            serde_json::json!([{"id":"s","name":"A","day_index":0,"rows":[]}]);
        assert!(validate_program(&p.to_string()).is_ok());
        for day in [
            serde_json::json!(-1),
            serde_json::json!(7),
            serde_json::json!(0.5),
            serde_json::Value::Null,
        ] {
            p["weeks"][0]["sessions"][0]["day_index"] = day;
            assert!(validate_program(&p.to_string()).is_err());
        }
        p["weeks"][0]["sessions"] = serde_json::json!([{"id":"s","name":"A","day_index":0,"rows":[]},{"id":"t","name":"B","day_index":0,"rows":[]}]);
        assert!(validate_program(&p.to_string()).is_err());
        p["start_date"] = serde_json::Value::Null;
        assert!(validate_program(&p.to_string()).is_err());
        p["weeks"][0]["sessions"] = serde_json::json!([{"id":"s","name":"A","rows":[]}]);
        assert!(validate_program(&p.to_string()).is_ok());
    }
    #[test]
    fn exercise_boundaries_and_links() {
        let mut e = json!({"id":"personal", "name":"Squat", "tags":[{"tag_id":"muscle:quadriceps","role":"primary"}]});
        assert!(validate_exercise(&e.to_string()).is_ok());
        e["name"] = json!("😀".repeat(75));
        assert!(validate_exercise(&e.to_string()).is_ok());
        e["name"] = json!("😀".repeat(76));
        assert!(validate_exercise(&e.to_string()).is_err());
        e["name"] = json!("Squat");
        e["tags"] = json!([]);
        assert!(
            validate_exercise(&e.to_string())
                .unwrap_err()
                .contains("almeno un tag")
        );
        e["tags"] = json!([{"tag_id":"a","role":null},{"tag_id":"a","role":null}]);
        assert!(validate_exercise(&e.to_string()).is_err());
        e["tags"] = json!([{"tag_id":"a","role":"other"}]);
        assert!(validate_exercise(&e.to_string()).is_err());
    }
    #[test]
    fn program_validation() {
        let mut p = json!({"id":"p","name":"Forza","folder_id":null,"weeks":[{"id":"w","name":"Settimana 1","sessions":[{"id":"s","name":"A","rows":[{"id":"r","exercise_id":null,"exercise_name":"","classification_id":null,"classification_name":"","classification_group":null,"sets":null,"reps":null,"intensity":"7–8","notes":""}]}]}]});
        assert!(validate_program(&p.to_string()).is_ok());
        p["weeks"][0]["sessions"][0]["rows"][0]["intensity"] = json!("a".repeat(5107));
        assert!(validate_program(&p.to_string()).is_err());
        p["weeks"][0]["sessions"][0]["rows"][0]["intensity"] = json!("");
        for invalid in [
            json!(0),
            json!(-1),
            json!(2.5),
            json!("4"),
            json!(9007199254740992_u64),
        ] {
            p["weeks"][0]["sessions"][0]["rows"][0]["sets"] = invalid;
            assert!(validate_program(&p.to_string()).is_err());
        }
        p["weeks"][0]["sessions"][0]["rows"][0]["sets"] = json!(4);
        p["weeks"][0]["sessions"][0]["rows"][0]["reps"] = json!(6);
        assert!(validate_program(&p.to_string()).is_ok());
        p["weeks"][0]["sessions"][0]["id"] = json!("w");
        assert!(validate_program(&p.to_string()).is_err());
        p["weeks"] = json!([]);
        assert!(validate_program(&p.to_string()).is_err());
        assert!(
            validate_folder(&json!({"id":"f","name":" ","parent_id":null}).to_string()).is_err()
        );
    }
    #[test]
    fn row_role_and_dynamic_classification_validation() {
        let mut p = json!({"id":"p","name":"Programma","folder_id":null,"weeks":[{"id":"w","name":"Settimana","sessions":[{"id":"s","name":"Sessione","rows":[{"id":"r","exercise_id":null,"exercise_name":"Squat","classification_id":"squat","classification_name":"Squat","classification_group":"custom-group","classification_group_name":"Tecnica","classification_color":"#1D4ED8","role_tag":{"id":"primary","name":"primary","number":1},"sets":3,"reps":5,"intensity":"80%","notes":""}]}]}]});
        assert!(validate_program(&p.to_string()).is_ok());
        for invalid in [json!(0), json!(-1), json!(1.5), json!("1"), json!(9007199254740992_u64)] {
            p["weeks"][0]["sessions"][0]["rows"][0]["role_tag"]["number"] = invalid;
            assert!(validate_program(&p.to_string()).is_err());
        }
        p["weeks"][0]["sessions"][0]["rows"][0]["role_tag"]["number"] = json!(1);
        p["weeks"][0]["sessions"][0]["rows"][0]["classification_color"] = json!("not a color");
        assert!(validate_program(&p.to_string()).is_err());
        p["weeks"][0]["sessions"][0]["rows"][0]["classification_color"] = json!(null);
        p["weeks"][0]["sessions"][0]["rows"][0]["classification_id"] = json!(null);
        p["weeks"][0]["sessions"][0]["rows"][0]["classification_group"] = json!(null);
        p["weeks"][0]["sessions"][0]["rows"][0]["classification_name"] = json!("");
        assert!(validate_program(&p.to_string()).is_err());
    }
    #[test]
    fn tag_validation() {
        for category in ["muscle", "movement", "equipment", "category", "custom"] {
            assert!(
                validate_tag(
                    &json!({"id":"a","name":"éccentric tempo","category":category}).to_string()
                )
                .is_ok()
            );
        }
        for value in [
            json!({"id":"a","name":" ","category":"custom"}),
            json!({"id":"a","name":"test","category":"unknown"}),
            json!({"id":null,"name":"test","category":"muscle"}),
        ] {
            assert!(validate_tag(&value.to_string()).is_err());
        }
        assert!(text(&"a".repeat(100), 100).is_ok());
        assert!(text(&"a".repeat(101), 100).is_err());
        assert!(text("\u{0085}", 100).is_ok());
        assert!(text("\u{feff}", 100).is_err());
    }
}
