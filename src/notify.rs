//! Notifications Windows. Le nom et l'icône affichés viennent de la clé
//! `AppUserModelId` que l'installateur écrit dans le registre.

use windows::{
    Data::Xml::Dom::XmlDocument,
    Foundation::TypedEventHandler,
    UI::Notifications::{ToastNotification, ToastNotificationManager},
    Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID,
    core::{HSTRING, h},
};

const APP_ID: &HSTRING = h!("TikTokRust.Desktop");

pub fn register() {
    let _ = unsafe { SetCurrentProcessExplicitAppUserModelID(APP_ID) };
}

/// Une notification qui échoue ne doit jamais gêner l'app : l'erreur est ignorée.
pub fn show(title: &str, body: &str, sound: bool, on_click: impl Fn() + Send + 'static) {
    let _ = try_show(title, body, sound, on_click);
}

fn try_show(
    title: &str,
    body: &str,
    sound: bool,
    on_click: impl Fn() + Send + 'static,
) -> windows::core::Result<()> {
    let xml = XmlDocument::new()?;
    xml.LoadXml(if sound {
        h!(r#"<toast><visual><binding template="ToastGeneric"><text/><text/></binding></visual></toast>"#)
    } else {
        h!(r#"<toast><visual><binding template="ToastGeneric"><text/><text/></binding></visual><audio silent="true"/></toast>"#)
    })?;
    // Texte posé par le DOM : aucun caractère d'un message ne peut casser le XML.
    let texts = xml.GetElementsByTagName(h!("text"))?;
    texts.Item(0)?.SetInnerText(&HSTRING::from(title))?;
    texts.Item(1)?.SetInnerText(&HSTRING::from(body))?;

    let toast = ToastNotification::CreateToastNotification(&xml)?;
    toast.Activated(&TypedEventHandler::new(move |_, _| {
        on_click();
        Ok(())
    }))?;
    ToastNotificationManager::CreateToastNotifierWithId(APP_ID)?.Show(&toast)
}

#[cfg(test)]
mod tests {
    #[test]
    fn page_messages_are_filtered() {
        use crate::PageMessage;
        let ok = r#"{"type":"message","name":"A \"<b>","preview":"x","avatar":""}"#;
        assert!(matches!(serde_json::from_str(ok), Ok(PageMessage::Message(_))));
        assert!(matches!(serde_json::from_str(r#"{"type":"fullscreen"}"#), Ok(PageMessage::Fullscreen)));
        for bad in ["fullscreen", r#"{"type":"run"}"#, r#"{"type":"message","name":1}"#] {
            assert!(serde_json::from_str::<PageMessage>(bad).is_err(), "{bad}");
        }
    }
}
