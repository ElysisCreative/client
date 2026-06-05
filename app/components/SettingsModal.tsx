import { version } from "../../package.json";
import { Button, Modal, Tabs } from "@heroui/react";
import { SettingsIcon } from "lucide-react";

export default function SettingsModal() {
  return (
    <Modal>
      <Button variant="tertiary" fullWidth>
        <SettingsIcon className="size-5" />
        Configuración
      </Button>
      <Modal.Backdrop>
        <Modal.Container size="cover" className="pl-28">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading className="font-semibold">Settings</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <Tabs orientation="vertical">
                <Tabs.ListContainer>
                  <Tabs.List
                    aria-label="Settings tabs"
                    className="bg-transparent"
                  >
                    <Tabs.Tab id="account">
                      Account
                      <Tabs.Indicator />
                    </Tabs.Tab>
                    <Tabs.Tab id="security">
                      Security
                      <Tabs.Indicator />
                    </Tabs.Tab>
                    <Tabs.Tab id="notifications">
                      Notifications
                      <Tabs.Indicator />
                    </Tabs.Tab>
                    <Tabs.Tab id="billing">
                      Billing
                      <Tabs.Indicator />
                    </Tabs.Tab>
                  </Tabs.List>
                </Tabs.ListContainer>
                <Tabs.Panel className="px-4" id="account">
                  <h3 className="mb-2 font-semibold">Account Settings</h3>
                  <p className="text-sm text-muted">
                    Manage your account information and preferences.
                  </p>
                </Tabs.Panel>
                <Tabs.Panel className="px-4" id="security">
                  <h3 className="mb-2 font-semibold">Security Settings</h3>
                  <p className="text-sm text-muted">
                    Configure two-factor authentication and password settings.
                  </p>
                </Tabs.Panel>
                <Tabs.Panel className="px-4" id="notifications">
                  <h3 className="mb-2 font-semibold">
                    Notification Preferences
                  </h3>
                  <p className="text-sm text-muted">
                    Choose how and when you want to receive notifications.
                  </p>
                </Tabs.Panel>
                <Tabs.Panel className="px-4" id="billing">
                  <h3 className="mb-2 font-semibold">Billing Information</h3>
                  <p className="text-sm text-muted">
                    View and manage your subscription and payment methods.
                  </p>
                </Tabs.Panel>
              </Tabs>
            </Modal.Body>
            <Modal.Footer className="justify-between">
              <p className="text-xs 2xl:text-sm text-muted">
                Crysis Client v{version}
              </p>
              <p className="text-xs 2xl:text-sm text-muted">
                © {new Date().getFullYear()} Crysis Creative™
              </p>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}
